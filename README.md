# 📱 WhatsApp Agent Tracker

Sistema completo de identificação de atendentes em conversas WhatsApp Business.
Cada mensagem enviada pelo painel fica registrada com o nome e cor do atendente responsável.

---

## 🚀 Instalação Rápida

```bash
# 1. Instalar dependências
npm install

# 2. Copiar e preencher variáveis de ambiente
cp .env.example .env

# 3. Iniciar o servidor
npm start
```

Acesse: **http://localhost:3000**

**Login padrão:** `admin@empresa.com` / `admin123`

---

## ⚙️ Configuração da API do WhatsApp Business

> ⚠️ Siga **todos** os passos abaixo para obter suas credenciais.

### Passo 1 — Criar conta Meta for Developers

1. Acesse [developers.facebook.com](https://developers.facebook.com)
2. Faça login com sua conta Facebook (ou crie uma)
3. Clique em **"Meus Apps"** → **"Criar App"**
4. Selecione **"Business"** como tipo
5. Preencha o nome do app e o e-mail de contato

### Passo 2 — Adicionar produto WhatsApp

1. No painel do app, clique em **"Adicionar produtos"**
2. Localize **"WhatsApp"** e clique em **"Configurar"**
3. Você terá acesso ao **WhatsApp Business API**

### Passo 3 — Obter as credenciais

No menu lateral, vá em **WhatsApp → Configuração da API**:

| Variável             | Onde encontrar                                            |
|----------------------|-----------------------------------------------------------|
| `WHATSAPP_TOKEN`     | **Token de acesso temporário** (válido 24h, para testes) |
| `PHONE_NUMBER_ID`    | ID do número de telefone (na mesma página)               |
| `VERIFY_TOKEN`       | Você define (ex: `meu_token_secreto_123`)                |

> Para produção, gere um **Token Permanente** via Meta Business Manager.

### Passo 4 — Configurar o Webhook

1. Em **WhatsApp → Configuração**, clique em **"Configurar webhook"**
2. **URL de callback:** `https://SEU_DOMINIO/webhook`
3. **Token de verificação:** o mesmo valor que você definiu em `VERIFY_TOKEN`
4. Após salvar, clique em **"Gerenciar"** e ative o campo **`messages`**

### Passo 5 — Adicionar número de teste ou real

- Em **WhatsApp → Configuração da API**, você pode adicionar até 5 números para teste sem custo
- Para produção, adicione um número real na seção **"Números de telefone"**

### Passo 6 — Preencher o .env

```env
WHATSAPP_TOKEN=EAAxxxxxxxx...     # Token da Meta
PHONE_NUMBER_ID=1234567890        # ID do número
VERIFY_TOKEN=meu_token_secreto    # Token do webhook (você escolhe)
PORT=3000
SESSION_SECRET=string_aleatoria_longa_aqui
NODE_ENV=production
```

---

## 🌐 Deploy em Produção (VPS / Servidor)

### Opção A — PM2 (recomendado)

```bash
npm install -g pm2
pm2 start server/index.js --name whatsapp-tracker
pm2 startup   # Iniciar automaticamente no boot
pm2 save
```

### Opção B — Systemd (Linux)

```ini
# /etc/systemd/system/whatsapp-tracker.service
[Unit]
Description=WhatsApp Agent Tracker
After=network.target

[Service]
WorkingDirectory=/caminho/para/whatsapp-agent-tracker
ExecStart=/usr/bin/node server/index.js
Restart=always
User=ubuntu
EnvironmentFile=/caminho/para/.env

[Install]
WantedBy=multi-user.target
```

```bash
systemctl enable whatsapp-tracker
systemctl start  whatsapp-tracker
```

### HTTPS obrigatório (Nginx + Certbot)

```nginx
server {
    listen 443 ssl;
    server_name SEU_DOMINIO.com;

    ssl_certificate     /etc/letsencrypt/live/SEU_DOMINIO.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/SEU_DOMINIO.com/privkey.pem;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

```bash
# Instalar certificado SSL gratuito
certbot --nginx -d SEU_DOMINIO.com
```

---

## 🧑‍💼 Como usar o sistema

### Login
- Cada atendente faz login com seu e-mail e senha
- A sessão dura 8 horas

### Identificação por mensagem
- Quando um atendente envia uma mensagem pelo painel, ela aparece com um **badge colorido** com o nome do atendente
- Mensagens de clientes aparecem sem badge (à esquerda)
- O histórico de atendentes fica visível no painel lateral direito

### Gerenciar atendentes (Admin)
1. Faça login como admin
2. No painel direito, clique em **"Gerenciar Atendentes"**
3. Cadastre novos atendentes com nome, e-mail, senha e cor personalizada

### Atribuir conversas
- No header de cada conversa, use o dropdown **"Atribuir a..."**
- A conversa fica vinculada a um atendente responsável

---

## 📂 Estrutura do Projeto

```
whatsapp-agent-tracker/
├── server/
│   ├── index.js          # Servidor principal + webhook
│   ├── database.js       # SQLite — schema e queries
│   ├── whatsapp.js       # WhatsApp Cloud API wrapper
│   └── routes/
│       ├── auth.js        # Login, logout, gestão de atendentes
│       └── conversations.js # Conversas, mensagens, envio
├── public/
│   ├── index.html        # Tela de login
│   ├── dashboard.html    # Painel principal
│   ├── css/
│   │   └── style.css     # Design premium dark mode
│   └── js/
│       └── dashboard.js  # Lógica do painel
├── data/                 # Banco SQLite (criado automaticamente)
├── .env.example          # Template de variáveis
└── package.json
```

---

## ☁️ Deploy no Render.com (Recomendado Gratuito 24/7)

O projeto possui suporte nativo a **Blueprint** do Render:

1. Acesse [dashboard.render.com](https://dashboard.render.com) e conecte seu GitHub
2. Clique em **"New"** → **"Blueprint"**
3. Selecione o repositório `whatsapp-agent-tracker`
4. O Render detectará automaticamente o arquivo `render.yaml` e pedirá apenas para preencher:
   - `WHATSAPP_TOKEN`
   - `PHONE_NUMBER_ID`
5. Clique em **Apply**

> ✨ **Vantagem do Blueprint:** O Render gera automaticamente valores aleatórios ultraseguros para o `VERIFY_TOKEN` e `SESSION_SECRET`. Após o deploy, basta ir nas configurações do serviço no Render para copiar o `VERIFY_TOKEN` gerado e colar no Webhook da Meta!

*(O arquivo `data/tracker.db` é salvo nativamente no disco da instância).*

---

## ▲ Deploy no Vercel (Serverless)

O projeto está 100% preparado para ser hospedado no Vercel:

1. Instale a CLI ou conecte seu repositório no painel da [vercel.com](https://vercel.com)
2. Clique em **"Add New Project"** → Importe `whatsapp-agent-tracker`
3. Em **Environment Variables**, adicione as variáveis do seu `.env`
4. Clique em **Deploy**

> ⚠️ **Nota importante sobre Serverless (Vercel):**  
> Como funções Serverless possuem um sistema de arquivos efêmero (somente leitura), no Vercel o banco SQLite é salvo no diretório `/tmp`. Isso significa que as conversas e mensagens cadastradas são **reiniciadas** caso as instâncias entrem em repouso (*cold start*).  
> 👉 **Para persistência permanente 24/7 gratuita** sem alterar o código, recomendamos fazer o deploy em serviços tradicionais de containers como **[Render.com](https://render.com)**, **[Railway](https://railway.app)** ou **[Fly.io](https://fly.io)**, onde o arquivo `data/tracker.db` é salvo em disco de forma permanente.

---

## 🔒 Segurança em Produção

- Troque `SESSION_SECRET` por uma string aleatória longa
- Use HTTPS (obrigatório para o webhook da Meta)
- Gere um **Token de Acesso Permanente** no Meta Business Manager
- Faça backup regular do arquivo `data/tracker.db`

---

## 📊 Funcionalidades

| Feature                               | Status |
|---------------------------------------|--------|
| Login por atendente                   | ✅     |
| Badge de identificação por mensagem   | ✅     |
| Histórico de atendentes por conversa  | ✅     |
| Atribuição de conversa a atendente    | ✅     |
| Webhook WhatsApp (receber mensagens)  | ✅     |
| Envio de mensagens pelo painel        | ✅     |
| Status de entrega (enviado/entregue)  | ✅     |
| Filtros por status da conversa        | ✅     |
| Busca de conversas                    | ✅     |
| Painel de estatísticas                | ✅     |
| Cadastro de atendentes (admin)        | ✅     |
| Polling em tempo real (3s)            | ✅     |
| Dark mode premium                     | ✅     |
