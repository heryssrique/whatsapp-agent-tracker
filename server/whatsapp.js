const axios = require('axios');

const BASE_URL = 'https://graph.facebook.com/v20.0';

function getHeaders() {
  return {
    Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
    'Content-Type': 'application/json',
  };
}

/**
 * Envia uma mensagem de texto para um número de telefone.
 * @param {string} to       - Número E.164 sem '+' (ex: "5511999999999")
 * @param {string} text     - Conteúdo da mensagem
 * @returns {object}        - Objeto com wamid (message ID do WhatsApp)
 */
async function sendTextMessage(to, text) {
  const phoneNumberId = process.env.PHONE_NUMBER_ID;
  const url = `${BASE_URL}/${phoneNumberId}/messages`;

  const payload = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'text',
    text: { preview_url: false, body: text },
  };

  const response = await axios.post(url, payload, { headers: getHeaders() });
  const wamid = response.data?.messages?.[0]?.id;
  return { wamid };
}

/**
 * Envia uma mensagem de template (HSM).
 */
async function sendTemplateMessage(to, templateName, languageCode = 'pt_BR', components = []) {
  const phoneNumberId = process.env.PHONE_NUMBER_ID;
  const url = `${BASE_URL}/${phoneNumberId}/messages`;

  const payload = {
    messaging_product: 'whatsapp',
    to,
    type: 'template',
    template: {
      name: templateName,
      language: { code: languageCode },
      components,
    },
  };

  const response = await axios.post(url, payload, { headers: getHeaders() });
  const wamid = response.data?.messages?.[0]?.id;
  return { wamid };
}

/**
 * Marca mensagem como lida.
 */
async function markAsRead(wamid) {
  const phoneNumberId = process.env.PHONE_NUMBER_ID;
  const url = `${BASE_URL}/${phoneNumberId}/messages`;

  await axios.post(url, {
    messaging_product: 'whatsapp',
    status: 'read',
    message_id: wamid,
  }, { headers: getHeaders() });
}

/**
 * Processa o payload do webhook do WhatsApp.
 * Retorna lista de eventos normalizados.
 */
function parseWebhookPayload(body) {
  const events = [];

  try {
    const entries = body?.entry || [];
    for (const entry of entries) {
      const changes = entry?.changes || [];
      for (const change of changes) {
        const value = change?.value;
        if (!value) continue;

        const phoneNumberId = value?.metadata?.phone_number_id;

        // Mensagens recebidas
        for (const msg of value?.messages || []) {
          events.push({
            type: 'message',
            phoneNumberId,
            from: msg.from,
            wamid: msg.id,
            timestamp: new Date(parseInt(msg.timestamp) * 1000).toISOString(),
            messageType: msg.type,
            text: msg.text?.body || null,
            contacts: value?.contacts || [],
          });
        }

        // Status de entrega
        for (const status of value?.statuses || []) {
          events.push({
            type: 'status',
            wamid: status.id,
            status: status.status,
            timestamp: new Date(parseInt(status.timestamp) * 1000).toISOString(),
          });
        }
      }
    }
  } catch (err) {
    console.error('[WhatsApp] Erro ao parsear webhook:', err.message);
  }

  return events;
}

module.exports = { sendTextMessage, sendTemplateMessage, markAsRead, parseWebhookPayload };
