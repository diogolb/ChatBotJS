// leitor de qr code
const qrcode = require('qrcode-terminal');
const { Client, Buttons, MessageMedia } = require('whatsapp-web.js');
const client = new Client();

// serviço de leitura do qr code
client.on('qr', qr => {
  qrcode.generate(qr, { small: true });
});
// apos isso ele diz que foi tudo certo
client.on('ready', () => {
  console.log('Tudo certo! WhatsApp conectado.');
});
// E inicializa tudo
client.initialize();

const delay = ms => new Promise(res => setTimeout(res, ms)); // delay helper

// ---- Estado de conversa por usuário ----
const S = {
  IDLE: 'IDLE',
  IDENTIFY: 'IDENTIFY',
  MENU: 'MENU',
  SUB_DOCS: 'SUB_DOCS',
  SUB_CORPO: 'SUB_CORPO',
  SUB_DUVIDAS: 'SUB_DUVIDAS',
  SUB_HUMANO: 'SUB_HUMANO'
};
const sessions = new Map(); // key: msg.from -> { state, nome, razao }

// ---- Helpers de UI (Buttons) ----
function buildMainMenuButtons() {
  // Máximo 3 botões por mensagem – aqui usamos duas rodadas quando necessário
  return [
    new Buttons(
      'Em que podemos te ajudar hoje?',
      [
        { id: 'BTN_DOCS', body: '1) Envio de Documentos' },
        { id: 'BTN_CORPO', body: '2) Cadastro Corpo Clínico' },
        { id: 'BTN_DUVIDAS', body: '3) Dúvidas' }
      ],
      'Rede Credenciada',
      'Escolha uma opção'
    ),
    new Buttons(
      'Mais opções',
      [
        { id: 'BTN_HUMANO', body: '4) Falar com colaborador' }
      ],
      'Rede Credenciada',
      'Escolha uma opção'
    )
  ];
}

function buildDocsButtons() {
  return new Buttons(
    'Documentos – escolha uma ação:',
    [
      { id: 'BTN_DOCS_ENVIAR', body: 'Enviar arquivo aqui' },
      { id: 'BTN_DOCS_EMAIL', body: 'Quero o e-mail' },
      { id: 'BTN_VOLTAR', body: '⬅️ Voltar ao menu' }
    ],
    'Rede Credenciada',
    'Selecione'
  );
}

function buildCorpoClinicoButtons() {
  return new Buttons(
    'Cadastro do Corpo Clínico:',
    [
      { id: 'BTN_CORPO_CHECKLIST', body: 'Receber checklist' },
      { id: 'BTN_CORPO_ENVIAR', body: 'Enviar dados agora' },
      { id: 'BTN_VOLTAR', body: '⬅️ Voltar ao menu' }
    ],
    'Rede Credenciada',
    'Selecione'
  );
}

function buildDuvidasButtons() {
  return new Buttons(
    'Dúvidas mais comuns:',
    [
      { id: 'BTN_DUV_PRAZOS', body: 'Prazos cadastrais' },
      { id: 'BTN_DUV_DOCS_OBR', body: 'Docs obrigatórios' },
      { id: 'BTN_DUV_PORTAL', body: 'Portal do Prestador' }
    ],
    'Rede Credenciada',
    'Selecione'
  );
}

function ensureSession(id) {
  if (!sessions.has(id)) sessions.set(id, { state: S.IDLE, nome: null, razao: null });
  return sessions.get(id);
}

async function sendTyping(chat, ms = 3000) {
  await delay(3000);
  await chat.sendStateTyping();
  await delay(ms);
}

// ---- Funil principal ----
client.on('message', async msg => {
  try {
    if (!msg.from.endsWith('@c.us')) return; // só 1:1

    const contact = await msg.getContact();
    const firstName = (contact.pushname || '').split(' ')[0] || 'Tudo bem';
    const chat = await msg.getChat();
    const sess = ensureSession(msg.from);

    // --- TRIGGER DE INÍCIO (saudações/menu) ---
    if (msg.body && /(menu|Menu|dia|tarde|noite|oi|Oi|Olá|olá|ola|Ola)/i.test(msg.body)) {
      sess.state = S.IDENTIFY;
      await sendTyping(chat);
      await client.sendMessage(
        msg.from,
        `Olá, ${firstName}! 👋\nSeja bem-vindo(a) ao setor de Rede Credenciada da Unimed Sorocaba.`
      );
      await sendTyping(chat);
      await client.sendMessage(
        msg.from,
        'Para começarmos, por favor se identifique:\n• *Razão Social*\n• *Seu nome*'
      );
      return;
    }

    // --- NUMÉRICO COMO FALLBACK PARA BOTÕES ---
    // Se estiver no MENU e o usuário mandar 1–4, transformamos em resposta de botão
    if (sess.state === S.MENU && msg.body && /^[1-4]$/.test(msg.body.trim())) {
      const mapa = { '1': 'BTN_DOCS', '2': 'BTN_CORPO', '3': 'BTN_DUVIDAS', '4': 'BTN_HUMANO' };
      // Simula um evento de buttons_response para reaproveitar o handler
      msg.type = 'buttons_response';
      msg.selectedButtonId = mapa[msg.body.trim()];
    }

    // --- HANDLER DE RESPOSTAS DE BOTÕES ---
    if (msg.type === 'buttons_response') {
      const id = msg.selectedButtonId;

      // MENU PRINCIPAL
      if (['BTN_DOCS', 'BTN_CORPO', 'BTN_DUVIDAS', 'BTN_HUMANO'].includes(id)) {
        switch (id) {
          case 'BTN_DOCS':
            sess.state = S.SUB_DOCS;
            await sendTyping(chat);
            await client.sendMessage(msg.from, buildDocsButtons());
            break;

          case 'BTN_CORPO':
            sess.state = S.SUB_CORPO;
            await sendTyping(chat);
            await client.sendMessage(msg.from, buildCorpoClinicoButtons());
            break;

          case 'BTN_DUVIDAS':
            sess.state = S.SUB_DUVIDAS;
            await sendTyping(chat);
            await client.sendMessage(msg.from, buildDuvidasButtons());
            break;

          case 'BTN_HUMANO':
            sess.state = S.SUB_HUMANO;
            await sendTyping(chat);
            await client.sendMessage(
              msg.from,
              '✅ Encaminhei seu contato para um colaborador da Rede Credenciada.\nPara agilizar, descreva brevemente o motivo do contato:'
            );
            break;
        }
        return;
      }

      // SUBMENUS
      if (sess.state === S.SUB_DOCS) {
        if (id === 'BTN_DOCS_ENVIAR') {
          await sendTyping(chat);
          await client.sendMessage(
            msg.from,
            'Perfeito. Envie o(s) documento(s) como *arquivo* (PDF, imagem ou planilha). Posso receber vários, um por vez.'
          );
          return;
        }
        if (id === 'BTN_DOCS_EMAIL') {
          await sendTyping(chat);
          await client.sendMessage(
            msg.from,
            '📧 Você também pode enviar por e-mail: *credenciamento@unimedsorocaba.coop.br*.\nAssim que validarmos e inserirmos no sistema, retornaremos por e-mail.'
          );
          return;
        }
        if (id === 'BTN_VOLTAR') {
          sess.state = S.MENU;
          await sendTyping(chat);
          const [m1, m2] = buildMainMenuButtons();
          await client.sendMessage(msg.from, m1);
          await delay(1500);
          await client.sendMessage(msg.from, m2);
          return;
        }
      }

      if (sess.state === S.SUB_CORPO) {
        if (id === 'BTN_CORPO_CHECKLIST') {
          await sendTyping(chat);
          await client.sendMessage(
            msg.from,
            '*Checklist – Corpo Clínico (PJ/Serviço):*\n• Contrato social e alterações\n• CNES\n• Alvará da Vigilância Sanitária\n• Licença de funcionamento\n• Certificado do RT (CRM)\n• Comprovante bancário\n\nPode enviar por aqui em arquivo, ou por e-mail: credenciamento@unimedsorocaba.coop.br'
          );
          return;
        }
        if (id === 'BTN_CORPO_ENVIAR') {
          await sendTyping(chat);
          await client.sendMessage(
            msg.from,
            'Certo! Informe, por favor:\n• *Razão Social*\n• *CNPJ*\n• *Especialidades/Serviços*\n• *Endereço*\n• *Responsável Técnico (nome e CRM)*'
          );
          return;
        }
        if (id === 'BTN_VOLTAR') {
          sess.state = S.MENU;
          await sendTyping(chat);
          const [m1, m2] = buildMainMenuButtons();
          await client.sendMessage(msg.from, m1);
          await delay(1500);
          await client.sendMessage(msg.from, m2);
          return;
        }
      }

      if (sess.state === S.SUB_DUVIDAS) {
        if (id === 'BTN_DUV_PRAZOS') {
          await sendTyping(chat);
          await client.sendMessage(
            msg.from,
            '⏱️ *Prazos cadastrais*: após o envio completo da documentação, a análise costuma levar *até 7 dias úteis*. Se houver pendências, avisaremos por este canal ou e-mail.'
          );
          return;
        }
        if (id === 'BTN_DUV_DOCS_OBR') {
          await sendTyping(chat);
          await client.sendMessage(
            msg.from,
            '📄 *Documentos obrigatórios* variam por tipo de prestador. Em geral: CNES, Alvará, Licença, RT (CRM), contrato social e comprovante bancário. Se quiser, peço o *checklist* exato para o seu caso.'
          );
          return;
        }
        if (id === 'BTN_DUV_PORTAL') {
          await sendTyping(chat);
          await client.sendMessage(
            msg.from,
            '🔗 *Portal do Prestador*: acesse o portal e utilize CPF/CNPJ para login. Em caso de dúvidas de acesso, posso orientar por aqui.'
          );
          return;
        }
      }
    }

    // --- COLETA DE IDENTIFICAÇÃO (texto livre) ---
    if (sess.state === S.IDENTIFY && msg.body) {
      // Aqui você pode tentar extrair Razão Social e Nome, mas para simplificar guardamos o texto completo
      sess.state = S.MENU;
      await sendTyping(chat);
      await client.sendMessage(msg.from, 'Obrigado! 🙏 Dados recebidos.');

      // Exibir MENU com botões (duas mensagens, por limite de 3 botões cada)
      await sendTyping(chat, 2000);
      const [m1, m2] = buildMainMenuButtons();
      await client.sendMessage(msg.from, m1);
      await delay(1500);
      await client.sendMessage(msg.from, m2);
      return;
    }

    // --- RECEBIMENTO DE MÍDIA (documentos) ---
    if (msg.hasMedia) {
      await sendTyping(chat);
      await client.sendMessage(
        msg.from,
        '✅ Documento recebido. Encaminharemos para análise. Se desejar, pode enviar mais arquivos.'
      );
      // (Opcional) Aqui você pode chamar sua função de encaminhar por e-mail.
      // Ex: forwardWhatsAppMediaToEmail({ ... })
      return;
    }

    // --- MENSAGENS NUMÉRICAS FORA DO MENU: encaminhar para MENU (qualquer dúvida) ---
    if (msg.body && /^[1-9]$/.test(msg.body.trim()) && sess.state !== S.MENU) {
      // Se usuário mandou número fora de contexto, reexibir menu
      sess.state = S.MENU;
      await sendTyping(chat);
      const [m1, m2] = buildMainMenuButtons();
      await client.sendMessage(msg.from, m1);
      await delay(1500);
      await client.sendMessage(msg.from, m2);
      return;
    }

  } catch (err) {
    console.error('Erro no handler:', err);
    try {
      await client.sendMessage(msg.from, '⚠️ Ocorreu um erro. Pode tentar novamente em instantes?');
    } catch {}
  }
});
