cat << 'EOF' > README.md
# Bot Bradesco Proativo - Integrador Telegram & Freshdesk

Bot do Telegram desenvolvido em Node.js para automação e criação de tickets de suporte proativo no Freshdesk a partir da base exportada do Siebel (`output.csv`).

## 🚀 Funcionalidades
- **Atualização automática da base**: Basta enviar o arquivo `.csv` (UTF-16LE, separado por tabulação `\t`) diretamente no grupo do Telegram — sem necessidade de comando ou restart do container.
- `/proativo [Identificador Primesys ou Junção] [Conclusão opcional]` - Cria ticket proativo no Freshdesk com os dados da planilha.
  - Se não for informada uma conclusão, utiliza o texto padrão da coluna `Descrição` da planilha.
  - Busca primeiro pelo `Identificador Primesys` / `Identificador TT Cliente`; caso não encontre, busca pela `Junção` / `Junção Serviço`.

## 🏷️ Padrão do Ticket Criado (Freshdesk)
- **Grupo**: `SUPORTE` (`47000643317`)
- **Tipo**: `BRADESCO`
- **Status inicial**: Pendente (`3`)
- **Prioridade**: Baixa (`1`)
- **Tags**: `BRADESCO`, `SUPORTE`, `CLARO EMPRESAS`, `ABERTURA CHAMADO BRADESCO`, `PRIMESYS` + tags dinâmicas (`JUNÇÃO <n>` e `UF:<sigla>`)

## 🛠️ Tecnologias
- Node.js
- Telegraf (Telegram Bot API)
- Axios (Integrador Freshdesk API v2)
- CSV Parser
- Docker & Docker Compose

## ▶️ Como subir
1. Configure o arquivo `.env` com `FRESHDESK_DOMAIN`, `FRESHDESK_API_KEY`, `TELEGRAM_TOKEN` e `CHAT_ID_AUTORIZADO`.
2. Execute:
```bash
docker compose up -d --build && docker compose logs -f