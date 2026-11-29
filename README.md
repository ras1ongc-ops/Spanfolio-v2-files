# Spanfolio WhatsApp Assistant

Premium branded WhatsApp chatbot for Spanfolio – Tender & Contract Consultancy.

## Included

- Preserves the existing Meta WhatsApp Cloud API webhook verification and request-signature validation.
- Two top-level customer paths: Tender Related Services and Contract Related Services.
- Tender services, three approved tender-value slabs, package selection and catalogue pricing.
- Contract services, three approved contract-value slabs, B&R / E&M selection where applicable, and catalogue pricing.
- Tender / contract ID and document collection.
- Enquiry notification and document forwarding to the administrator.
- Administrator-controlled approval. A final quotation PDF is generated and sent only after an `APPROVE` command.
- Spanfolio landing page using the exact logo extracted from the supplied Spanfolio quotation PDF.
- Privacy, data-deletion and health endpoints.

## Important before production

**Pending enquiries are currently stored in server memory.** They are lost if the Render service restarts or is redeployed. This version is suitable for controlled testing, but connect a persistent database (for example, PostgreSQL) before relying on it for live customer enquiries. Do not treat a successful Render deploy as proof that Meta messaging has been tested end-to-end.

The final quotation PDF is sent to the customer only after the administrator approves the enquiry. Catalogue rates shown by the bot are not a final quotation; applicable lump-sum charges and final scope are confirmed by the administrator.

## Render deployment

1. Keep the existing Render web service and connected GitHub repository.
2. Replace the repository files with this project and commit to the same `main` branch.
3. In Render, confirm the existing environment variables remain set. Do not delete or rotate `VERIFY_TOKEN`, `META_APP_SECRET`, `WHATSAPP_TOKEN`, `PHONE_NUMBER_ID`, or `ADMIN_WHATSAPP_NUMBER`.
4. Set `BUSINESS_NAME` to `Spanfolio` if desired. `GRAPH_API_VERSION` is optional and defaults to `v27.0`.
5. Render runs `npm install` and `npm start` from the repository root.
6. Keep the Meta webhook callback URL unchanged (`https://YOUR-RENDER-DOMAIN/webhook`) and retain the same verify token.
7. Test `/health`, then send a real WhatsApp message from a non-admin phone.

## Customer flow

- Send `Hi` or `MENU` to show the main menu.
- Select Tender or Contract services and follow the numbered prompts.
- Upload relevant images / PDFs and send the Tender ID / Name of Work as text.
- Send `DONE` to submit. The customer receives a request ID and confirmation.

## Administrator commands

Send commands from the WhatsApp number configured as `ADMIN_WHATSAPP_NUMBER`:

- `PENDING` – list requests pending review.
- `APPROVE REQUEST_ID SERVICE_FEE ADDITIONAL_CHARGES GST` – create the branded quotation PDF and send it to the customer. Use numeric amounts in INR; enter `0` for charges that do not apply.
- `REJECT REQUEST_ID reason` – mark for follow-up and notify the customer. This does not generate a quotation.

Example format (use the actual request ID and approved amounts):

`APPROVE SPF-20261130-0001 2500 500 0`

## Local development

Requires Node.js 20 or later.

```bash
npm install
cp .env.example .env
# Fill .env with test Meta credentials; never commit it.
npm run check
npm start
```

## Security

- Never upload `.env` or real tokens to GitHub.
- Do not share screenshots exposing secret values.
- Keep the administrator WhatsApp number accurate and restricted.
- The current in-memory request store is not durable; add a database before production use.
