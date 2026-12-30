![Gerador de propostas comerciais](.github/banner.png)

# Gerador de propostas comerciais

[![Testes](https://github.com/CodeWhispering/proposal-generator/actions/workflows/testes.yml/badge.svg)](https://github.com/CodeWhispering/proposal-generator/actions/workflows/testes.yml)

Monte propostas comerciais a partir de **modelos** com seções e **variáveis** (`{{cliente}}`, `{{total}}`, `{{prazo}}`…), veja a **prévia ao vivo** e envie um **link**. O cliente lê a proposta, baixa o **PDF** e **aceita on-line** com nome e e-mail. O aceite guarda uma **impressão digital (SHA-256)** do conteúdo, para conferir depois que nada mudou. Uma proposta enviada não é editada: cada mudança vira uma **nova versão**.

![Editor com prévia ao vivo](screenshots/desktop.png)

## O que faz

- **Modelos** reutilizáveis: título, seções, itens, cronograma, condições e validade padrão. Dá para "salvar como modelo" a partir de qualquer rascunho.
- **Editor** de rascunho:
  - seções com título e texto, que podem ser reordenadas e removidas;
  - formatação simples: parágrafos, linhas com `- ` viram lista e `**negrito**`;
  - botões para **inserir variáveis** onde está o cursor;
  - **investimento** (descrição, quantidade e valor) com total ao vivo;
  - **cronograma** em semanas;
  - condições de pagamento.
- **Prévia ao vivo**: o mesmo código monta o texto no painel, na página do cliente e no PDF, então o que você vê é o que o cliente recebe. Variáveis desconhecidas (um `{{nome_do_cliente}}` digitado errado) aparecem em destaque.
- **Envio**: confere variáveis desconhecidas, itens, dados da empresa e validade antes de gerar o **link** (código depois do `#`, fora de logs e do `Referer`). Também tem atalho de e-mail com o link.
- **Página do cliente** (`/proposta.html`):
  - documento com capa, seções, investimento, cronograma em barras e **PDF**;
  - **aceite** com nome igual ao do contato (sem diferença de acento ou maiúsculas), e-mail e "li e aceito";
  - **recusa** com motivo opcional;
  - registro de **visualizações** (quantas vezes, primeira e última);
  - depois da validade, a proposta aparece **vencida**;
  - uma versão antiga leva para a atual.
- **Impressão digital**: o aceite grava o SHA-256 do conteúdo e os dados da empresa daquele momento. Mudar o cadastro depois não altera o documento aceito, e **"Conferir integridade"** recalcula o SHA-256 e compara.
- **Versões**: "nova versão" cria a v2 como rascunho (mesmo número) e marca a anterior como substituída. A aceita não muda.
- **Duplicar** para outro cliente.
- **Resumo**: valor em aberto, valor aceito, taxa de aceite, tempo médio até o aceite, propostas não abertas.
- **PDF** A4 gerado no servidor com **pdf-lib**: capa, texto com negrito e listas, tabela de investimento, cronograma, situação (com a impressão digital, se aceita) e "página X de Y".

| Proposta aceita no painel | Página do cliente | PDF | Celular |
|---|---|---|---|
| ![Aceita](screenshots/aceita.png) | ![Cliente](screenshots/cliente.png) | ![PDF](screenshots/pdf.png) | ![Celular](screenshots/mobile.png) |

## Como rodar

> **No Windows:** dois cliques em `iniciar.bat` instalam as dependências (só na primeira vez) e abrem o projeto com os dados de demonstração.

Requer **Node.js 22.13 ou mais novo**. O banco é o SQLite embutido no Node, e a única dependência de produção é o `pdf-lib` (MIT).

```bash
npm install
npm run build && npm start      # painel: http://127.0.0.1:3041 · cliente: /proposta.html#código
# desenvolvimento: npm run dev  (API + Vite em http://localhost:5173)
```

Na primeira vez, preencha **Empresa e modelos** (nome, CNPJ opcional, contato, rodapé do PDF).

| `.env` | Padrão | |
|---|---|---|
| `HOST` / `PORT` | `127.0.0.1` / `3041` | fora do localhost exige `API_KEY` |
| `API_KEY` | — | 16+ caracteres; protege o painel (a página da proposta continua pública) |
| `PUBLIC_BASE_URL` | — | endereço público para os links no painel e no PDF, ex.: `https://propostas.suaempresa.com.br` |
| `FUSO` | `-03:00` | |
| `DATABASE_FILE` | `data/propostas.db` | |

### Demonstração

```bash
npm run build && npm run demo   # http://127.0.0.1:3041
```

Traz uma empresa inventada (com o CNPJ de exemplo da documentação, 11.222.333/0001-81), 2 modelos (site institucional e consultoria) e 7 propostas em todas as situações: aceita, recusada, vencida, com nova versão, aberta para aceite, não aberta e rascunho. O terminal mostra o link de uma proposta para testar o aceite.

## API

| Método | Rota | |
|---|---|---|
| GET | `/api/publico/:codigo[?visita=1]` · `/api/publico/:codigo/pdf` | **públicas** |
| POST | `/api/publico/:codigo/aceite` · `/recusa` | **públicas**: `{ name, email, agree }` · `{ reason }` |
| GET | `/api/config` · `/api/resumo` | painel |
| GET/POST | `/api/propostas` | `?situacao=&q=` · `{ templateId, clientName, clientCompany, clientEmail, … }` |
| GET/PATCH/DELETE | `/api/propostas/:id` | só rascunho muda ou é excluído |
| POST | `/api/propostas/:id/envio` · `/nova-versao` · `/copia` | |
| GET | `/api/propostas/:id/pdf` · `/verificacao` | |
| PUT | `/api/empresa` | |
| POST/PUT | `/api/modelos[/:id]` | |

## Testes

```bash
npm test
```

São 28 testes:

- montagem: variáveis, parágrafos, listas, negrito e total;
- impressão digital: muda com qualquer alteração do conteúdo e não depende da ordem das chaves;
- numeração e validação;
- envio bloqueado com variável desconhecida ou sem itens;
- trava depois de enviada e visitas;
- aceite (nome sem diferença de acento, e-mail, confirmação, uma vez só);
- integridade depois de mudar o cadastro da empresa, ou de mexer no banco;
- recusa e vencimento, versões e cópia;
- resumo;
- PDF válido com várias páginas (até com emoji);
- a API: chave, rascunho não público, PDF e aceite;
- o painel e a página do cliente em jsdom contra o servidor real, com o relógio fixo: prévia ao vivo, variável desconhecida, inserir variável, enviar, nova versão e aceitar.

## Estrutura

```
server/shared/render.js  montagem do texto (variáveis, listas, negrito, totais) — servidor e painel
server/proposals.js      regras: modelos, propostas, envio, versões, aceite, impressão digital
server/pdf.js            PDF com pdf-lib       server/app.js   API (pública + painel)
src/main.js  painel      src/proposta.js  página do cliente      src/doc.js  desenho do documento
```

## Limitações

- O aceite on-line registra nome, e-mail, data e o conteúdo aceito. **Não é assinatura digital com certificado (ICP-Brasil)**: para contratos que exigem isso, use um serviço de assinatura.
- Não envia e-mail sozinho: o painel copia o link e abre um e-mail pronto no seu programa de e-mail.
- O PDF usa a fonte padrão Helvetica/Times: emojis e símbolos fora do Latin-1 saem como "?".

## Licença

MIT
