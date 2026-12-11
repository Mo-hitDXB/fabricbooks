// Edge Function: reads a photo of a bill with Claude and returns its details as JSON for the bill form.
// The Anthropic API key lives only here, as a Supabase secret (ANTHROPIC_API_KEY) – never in the app.
// Only signed-in members of the company who may create bills can use it. Nothing is stored: the photo is sent to
// Claude, the answer is returned to the app, and the person checks it before saving.
import Anthropic from 'npm:@anthropic-ai/sdk';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const s = { type: ['string', 'null'] };
const party = { type: 'object', additionalProperties: false, required: ['name', 'trn', 'phone', 'address'], properties: { name: s, trn: s, phone: s, address: s } };
// Same shape as SCANNED_BILL_SCHEMA in packages/core/src/billScan.ts
const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['seller', 'buyer', 'bill_no', 'date', 'due_date', 'currency', 'prices_include_vat', 'lines', 'subtotal', 'vat', 'total', 'notes'],
  properties: {
    seller: party, buyer: party, bill_no: s, date: s, due_date: s, currency: s, prices_include_vat: { type: ['boolean', 'null'] },
    lines: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['description', 'design_no', 'qty', 'unit', 'rate', 'vat_rate', 'amount'], properties: { description: { type: 'string' }, design_no: s, qty: s, unit: s, rate: s, vat_rate: s, amount: s } } },
    subtotal: s, vat: s, total: s, notes: s,
  },
};

const SYSTEM = `You read photos of bills, invoices, delivery notes and receipts for a textile trading business in the UAE, and return their contents as JSON.

Copy what is printed; never invent values. Use null for anything you cannot read or that is not on the document.
- seller is the business that issued the document (usually the letterhead at the top); buyer is who it is billed or delivered to ("Bill to", "M/s", "Customer").
- trn is the 15-digit UAE Tax Registration Number, digits only.
- date and due_date as YYYY-MM-DD. UAE documents write dates day first: 03/04/2026 is 3 April 2026.
- Numbers as plain decimals without thousands separators or currency, e.g. "1250.50".
- One entry in lines per item row, in printed order. description is the item text as printed (fabric, quality, colour). design_no is a design / article / style code if one is printed for that row. unit as printed (yard, meter, piece, roll, kg...). rate is the price per unit and amount the row total, both as printed. vat_rate is the row's VAT percent if printed, else null.
- Do not put subtotal, VAT, discount, delivery or other charge rows into lines; mention charges and discounts in notes.
- prices_include_vat is true only if the document says rates or amounts include VAT.
- Handwritten bills are common: read them as carefully as printed ones.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { company_id, image, media_type, side } = await req.json();
    if (!company_id || typeof image !== 'string' || !image) return json({ error: 'No photo received' }, 400);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(media_type)) return json({ error: 'Use a JPEG, PNG or WebP photo' }, 400);
    if (image.length > 7_000_000) return json({ error: 'The photo is too large' }, 413);

    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
    const module = side === 'seller' ? 'purchases' : 'sales';
    const [{ data: canBill }, { data: canExpense }] = await Promise.all([
      userClient.rpc('has_perm', { p_company: company_id, p_module: module, p_perm: 'create' }),
      userClient.rpc('has_perm', { p_company: company_id, p_module: 'expenses', p_perm: 'create' }),
    ]);
    if (!canBill && !canExpense) return json({ error: 'You cannot create these bills' }, 403);

    if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'Reading bills from photos is not set up yet (no ANTHROPIC_API_KEY secret). See SETUP_GUIDE.md.' }, 501);
    const client = new Anthropic();

    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      // if the model declines, the API retries on a fallback model in the same call
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type, data: image } },
          { type: 'text', text: 'Read this document and return its details.' },
        ],
      }],
    } as never) as Anthropic.Beta.BetaMessage;

    if (response.stop_reason === 'refusal') return json({ error: 'This photo could not be read. Fill the bill by hand.' }, 422);
    if (response.stop_reason === 'max_tokens') return json({ error: 'The document is too long to read in one go. Photograph it in parts.' }, 422);
    const text = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')?.text;
    if (!text) return json({ error: 'No answer from the reader' }, 502);
    return json({ bill: JSON.parse(text) });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Too many photos at once – try again in a minute.' }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'The ANTHROPIC_API_KEY secret is not valid.' }, 500);
    if (e instanceof Anthropic.APIError) return json({ error: `Reader error (${e.status})` }, 502);
    return json({ error: (e as Error).message }, 400);
  }
});
