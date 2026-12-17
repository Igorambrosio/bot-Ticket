require('dotenv').config();
const { Telegraf } = require('telegraf');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');

const bot = new Telegraf(process.env.TELEGRAM_TOKEN);
const api = axios.create({
    baseURL: `https://${process.env.FRESHDESK_DOMAIN}.freshdesk.com/api/v2`,
    headers: {
        'Authorization': `Basic ${Buffer.from(process.env.FRESHDESK_API_KEY + ':X').toString('base64')}`,
        'Content-Type': 'application/json'
    }
});

const DATA_DIR = path.join(__dirname, 'data');
const CSV_PATH = path.join(DATA_DIR, 'output.csv');
const CHAT_AUTORIZADO = process.env.CHAT_ID_AUTORIZADO ? String(process.env.CHAT_ID_AUTORIZADO).trim() : null;

const LISTA_CC = [
    "caesdwan@primesys.com.br",
    "luiz.carlossantos@claro.com.br",
    "washington.delanio@claro.com.br",
    "felipe.a.pereira@globalhitss.com.br",
    "op.osasco@primesys.com.br",
    "atendimento@gowifi.com.br"
];

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

function normalizarDigitos(valor) {
    return String(valor || '').replace(/\D/g, '').replace(/^0+/, '');
}

function contarRegistrosCsv(caminho) {
    return new Promise((resolve) => {
        let count = 0;
        if (!fs.existsSync(caminho)) return resolve(0);

        fs.createReadStream(caminho, { encoding: 'utf16le' })
            .pipe(csv({
                separator: '\t',
                mapHeaders: ({ header }) => header ? header.replace(/^\ufeff/, '').trim() : header
            }))
            .on('data', (row) => {
                if (row['Identificador Primesys'] || row['Identificador TT Cliente'] || row['Junção Serviço']) {
                    count++;
                }
            })
            .on('end', () => resolve(count))
            .on('error', () => resolve(0));
    });
}

// Busca primeiro por Identificador Primesys / TT Cliente; se não achar, busca por Junção / Junção Serviço
function buscarPorIdentificadorOuJuncao(termoAlvo) {
    return new Promise((resolve, reject) => {
        if (!fs.existsSync(CSV_PATH)) {
            return reject(new Error('Base output.csv não encontrada. Envie a planilha no grupo primeiro.'));
        }

        const alvoUpper = String(termoAlvo).trim().toUpperCase();
        const alvoDigitos = normalizarDigitos(termoAlvo);

        let matchPorId = null;
        let matchPorJuncao = null;

        fs.createReadStream(CSV_PATH, { encoding: 'utf16le' })
            .pipe(csv({
                separator: '\t',
                mapHeaders: ({ header }) => header ? header.replace(/^\ufeff/, '').trim() : header
            }))
            .on('data', (row) => {
                const idPrimesys = String(row['Identificador Primesys'] || '').trim().toUpperCase();
                const idTTCliente = String(row['Identificador TT Cliente'] || '').trim().toUpperCase();

                if (!matchPorId && (idPrimesys === alvoUpper || idTTCliente === alvoUpper)) {
                    matchPorId = row;
                }

                if (!matchPorJuncao && alvoDigitos) {
                    const juncaoServicoDig = normalizarDigitos(row['Junção Serviço']);
                    const juncaoRawDig = normalizarDigitos(row['Junção']);
                    if ((juncaoServicoDig && juncaoServicoDig === alvoDigitos) ||
                        (juncaoRawDig && juncaoRawDig === alvoDigitos)) {
                        matchPorJuncao = row;
                    }
                }
            })
            .on('end', () => resolve(matchPorId || matchPorJuncao))
            .on('error', (err) => reject(err));
    });
}

function montarDescricaoHtml(row, conclusaoCustom) {
    const primeId = (row['PRIME Id'] || '').trim();
    const nomeFantasia = (row['Nome Fantasia'] || '').trim();
    const chamadoInterno = (row['Identificador Primesys'] || row['Identificador TT Cliente'] || '').trim();
    const nomeLogico = (row['Nome Lógico/Ramal'] || '').trim();
    const descSiebel = (row['Descrição'] || '').trim();

    let corpo = descSiebel;

    if (corpo) {
        if (/Chamado interno\s*:\s*(?=Nome Lógico)/i.test(corpo) && chamadoInterno) {
            corpo = corpo.replace(
                /Chamado interno\s*:\s*/i,
                `Chamado interno : ${chamadoInterno} `
            );
        }

        if (conclusaoCustom) {
            if (/Colusão da análise\s*:.*$/i.test(corpo)) {
                corpo = corpo.replace(/Colusão da análise\s*:.*$/i, `Conclusão da análise : ${conclusaoCustom}`);
            } else if (/Conclusão da análise\s*:.*$/i.test(corpo)) {
                corpo = corpo.replace(/Conclusão da análise\s*:.*$/i, `Conclusão da análise : ${conclusaoCustom}`);
            } else {
                corpo += `<br>Conclusão da análise : ${conclusaoCustom}`;
            }
        }

        const rotulos = [
            'Cliente', 'Chamado interno', 'Nome Lógico/Ramal', 'Solução Id',
            'Telefone', 'Link', 'Reclamação', 'Acionamento\\(s\\)',
            'Agendamento', 'E-mail', 'Expediente', 'Endereço',
            'Colusão da análise', 'Conclusão da análise'
        ];
        const regexRotulos = new RegExp(`\\s+(?=(?:${rotulos.join('|')})\\s*:)`, 'gi');
        corpo = corpo.replace(regexRotulos, '<br>');

        return corpo;
    }

    const logradouro = `${row['Tipo Log'] || ''} ${row['Logradouro'] || ''}`.trim();
    const numero = (row['Número'] || 'S/N').trim();
    const cidade = (row['Cidade'] || '').trim();
    const uf = (row['Estado'] || '').trim();
    const conclusaoFinal = conclusaoCustom || 'ABERTO CHAMADO PARA GOWIFI';

    return (
        `Cliente : ${primeId}  ${nomeFantasia}<br>` +
        `Chamado interno : ${chamadoInterno}<br>` +
        `Nome Lógico/Ramal : ${nomeLogico}<br>` +
        `Endereço : ${logradouro}, Nº ${numero} - ${cidade} - ${uf}<br>` +
        `Conclusão da análise : ${conclusaoFinal}`
    );
}

// Upload automático da planilha .csv no grupo (sem comando)
bot.on('document', async (ctx) => {
    if (CHAT_AUTORIZADO && String(ctx.chat.id) !== CHAT_AUTORIZADO) return;

    const doc = ctx.message.document;
    if (!doc || !doc.file_name || !doc.file_name.toLowerCase().endsWith('.csv')) {
        return;
    }

    const msgStatus = await ctx.reply(`📥 Recebendo base "${doc.file_name}"...`);

    try {
        const fileLink = await ctx.telegram.getFileLink(doc.file_id);
        const response = await axios.get(fileLink.href, { responseType: 'stream' });

        const writer = fs.createWriteStream(CSV_PATH);
        response.data.pipe(writer);

        await new Promise((resolve, reject) => {
            writer.on('finish', resolve);
            writer.on('error', reject);
        });

        const total = await contarRegistrosCsv(CSV_PATH);
        await ctx.telegram.editMessageText(
            ctx.chat.id,
            msgStatus.message_id,
            null,
            `✅ Base Proativa atualizada com sucesso!\n📊 Registros carregados: ${total}`
        );
    } catch (err) {
        console.error('❌ Erro ao atualizar CSV:', err.message);
        await ctx.telegram.editMessageText(
            ctx.chat.id,
            msgStatus.message_id,
            null,
            `❌ Falha ao atualizar a base CSV: ${err.message}`
        );
    }
});

// Comando /proativo <Identificador Primesys ou Junção> [Conclusão Opcional]
bot.command('proativo', async (ctx) => {
    if (CHAT_AUTORIZADO && String(ctx.chat.id) !== CHAT_AUTORIZADO) return;

    const partes = ctx.message.text.trim().split(/\s+/);
    if (partes.length < 2) {
        return ctx.reply('⚠️ Use: /proativo [Identificador Primesys ou Junção]');
    }

    const termoAlvo = partes[1].trim();
    const conclusaoCustom = partes.slice(2).join(' ').trim();

    await ctx.reply(`⏳ Criando ticket PROATIVO para: ${termoAlvo}...`);

    try {
        const row = await buscarPorIdentificadorOuJuncao(termoAlvo);
        if (!row) {
            return ctx.reply(`❌ Identificador ou junção "${termoAlvo}" não encontrado no output.csv atual.`);
        }

        const primeId = (row['PRIME Id'] || '').trim();
        const nomeFantasia = (row['Nome Fantasia'] || '').trim();
        const chamadoInterno = (row['Identificador Primesys'] || row['Identificador TT Cliente'] || '').trim();
        const juncao = String(row['Junção Serviço'] || '').replace(/\D/g, '').trim();
        const uf = String(row['Estado'] || '').trim().toUpperCase();

        const localidadeTexto = `${primeId}   ${nomeFantasia}`.trim();
        const agenciaExibicao = juncao ? `${juncao} - ${nomeFantasia}` : localidadeTexto;
        const assunto = `ABERTURA DE CHAMADO PROATIVO:  ${localidadeTexto}`;

        const tags = [
            "BRADESCO",
            "SUPORTE",
            "CLARO EMPRESAS",
            "ABERTURA CHAMADO BRADESCO",
            "PRIMESYS"
        ];
        if (juncao) tags.push(`JUNÇÃO ${juncao}`);
        if (uf) tags.push(`UF:${uf}`);

        const payload = {
            subject: assunto,
            email: "gabriel.andrade@globalhitss.com.br",
            cc_emails: LISTA_CC,
            priority: 1, // Baixa
            status: 3,   // Pendente
            type: "BRADESCO",
            group_id: 47000643317, // SUPORTE
            tags,
            description: montarDescricaoHtml(row, conclusaoCustom),
            custom_fields: {
                cf_localidade: localidadeTexto,
                cf_ticket_interno_clienteoperadora: chamadoInterno || termoAlvo,
                cf_ocorreu_sada_no_estoque: false,
                cf_se_ocorreu_sada_estoque_informar_o_id: "ñ"
            }
        };

        const res = await api.post('/tickets', payload);
        await ctx.reply(
            `✅ Ticket PROATIVO #${res.data.id} criado!\n` +
            `📍 Agência: ${agenciaExibicao}\n` +
            `🔗 https://${process.env.FRESHDESK_DOMAIN}.freshdesk.com/a/tickets/${res.data.id}`
        );
    } catch (error) {
        console.error('❌ Erro /proativo:', error.response?.data || error.message);
        await ctx.reply(`❌ Erro ao criar ticket: ${JSON.stringify(error.response?.data?.errors || error.message)}`);
    }
});

bot.launch().then(() => console.log('🤖 Bot Proativo Online!'));

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));