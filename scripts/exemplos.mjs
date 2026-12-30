// Empresa, clientes e propostas de exemplo (todos inventados). O único documento é o CNPJ de
// exemplo da documentação (11.222.333/0001-81). Datas relativas a hoje.
import { addDays, todayAt } from '../server/shared/dates.js';

export const SITE = {
  name: 'Site institucional',
  title: 'Site institucional para {{empresa_cliente}}',
  validityDays: 15,
  sections: [
    { title: 'Apresentação', body: 'Olá, {{cliente}}! Obrigado pela conversa. Esta proposta descreve como a {{empresa}} vai construir o novo site da **{{empresa_cliente}}**, com o investimento e o prazo de cada etapa.' },
    { title: 'Objetivo', body: 'Ter um site rápido, que funcione bem no celular e ajude os clientes a encontrar a empresa, ver os serviços e entrar em contato pelo WhatsApp.' },
    { title: 'Escopo', body: '- Até **6 páginas**: início, sobre, serviços, galeria, perguntas frequentes e contato\n- Layout próprio, pensado primeiro para o celular\n- Formulário de contato e botão de WhatsApp\n- Configuração do Google Meu Negócio e do domínio\n- Treinamento de 1 hora para editar textos e fotos' },
    { title: 'Fora do escopo', body: 'Textos e fotos profissionais (podemos indicar parceiros), loja virtual e integrações com sistemas internos. Se precisar, fazemos um orçamento à parte.' },
    { title: 'Garantia e suporte', body: '30 dias de garantia para qualquer ajuste depois da publicação. Depois disso, suporte opcional mensal.' },
  ],
  items: [
    { description: 'Planejamento, layout e protótipo', quantity: 1, unitCents: 180000 },
    { description: 'Desenvolvimento das páginas', quantity: 6, unitCents: 45000 },
    { description: 'Publicação, domínio e Google Meu Negócio', quantity: 1, unitCents: 60000 },
  ],
  timeline: [
    { phase: 'Planejamento e layout', weeks: 2 },
    { phase: 'Desenvolvimento', weeks: 3 },
    { phase: 'Revisões e publicação', weeks: 1 },
  ],
  paymentTerms: '50% na aprovação e 50% na publicação, por Pix ou boleto. Proposta válida até {{validade}}.',
};
export const CONSULTORIA = {
  name: 'Consultoria de processos',
  title: 'Organização de processos — {{empresa_cliente}}',
  validityDays: 10,
  sections: [
    { title: 'Contexto', body: '{{cliente}}, pelo que conversamos, a equipe perde tempo com planilhas soltas e retrabalho no atendimento. A proposta é mapear o processo atual e montar uma rotina mais simples, com as ferramentas que a {{empresa_cliente}} já usa.' },
    { title: 'Como vamos trabalhar', body: '- Entrevistas com quem executa o processo\n- Mapa do processo atual e dos gargalos\n- Proposta do novo fluxo, validada com a equipe\n- Acompanhamento das 2 primeiras semanas no novo fluxo' },
    { title: 'Entregas', body: 'Mapa do processo, manual do novo fluxo e um painel simples de acompanhamento. Prazo total: **{{prazo}}**.' },
  ],
  items: [
    { description: 'Diagnóstico e mapeamento (horas)', quantity: 16, unitCents: 18000 },
    { description: 'Desenho do novo fluxo e manual (horas)', quantity: 12, unitCents: 18000 },
    { description: 'Acompanhamento da implantação (horas)', quantity: 8, unitCents: 18000 },
  ],
  timeline: [
    { phase: 'Diagnóstico', weeks: 1 },
    { phase: 'Novo fluxo', weeks: 2 },
    { phase: 'Implantação acompanhada', weeks: 2 },
  ],
  paymentTerms: 'Pagamento em 2 parcelas: na aprovação e no fim do diagnóstico.',
};

export function seed(p, clock, base = Date.now()) {
  /** `n` dias a partir de hoje, às `h` horas (Brasília); nunca depois do "agora". */
  const day = (n, h = 10) => (clock.now = new Date(Math.min(base, Date.parse(`${todayAt(-180, base + n * 86_400_000)}T${String(h).padStart(2, '0')}:00:00-03:00`))));
  p.saveCompany({ name: 'Byte Certo Soluções (exemplo)', document: '11.222.333/0001-81', contact: 'contato@bytecerto.exemplo · (19) 3400-0000', footer: 'Proposta de exemplo gerada pela demonstração' });
  const site = p.saveTemplate(SITE);
  const cons = p.saveTemplate(CONSULTORIA);
  const out = {};

  day(-14);
  const a = p.create({ templateId: site.id, clientName: 'Fernanda Costa', clientCompany: 'Padaria Estrela', clientEmail: 'fernanda@padaria-estrela.exemplo' });
  const at = p.send(a.id).token;
  day(-13, 9);
  p.publicView(at, { countView: true });
  day(-12, 15);
  p.publicView(at, { countView: true });
  p.accept(at, { name: 'Fernanda Costa', email: 'fernanda@padaria-estrela.exemplo', agree: true });
  out.accepted = a.id;

  day(-20);
  const v = p.create({ templateId: cons.id, clientName: 'Paulo Lima', clientCompany: 'Gráfica Expressa', clientEmail: 'paulo@graficaexpressa.exemplo' });
  const vt = p.send(v.id).token;
  day(-19);
  p.publicView(vt, { countView: true });

  day(-9);
  const r = p.create({ templateId: cons.id, clientName: 'Sônia Prado', clientCompany: 'Escritório Ponto Certo', clientEmail: 'sonia@pontocerto.exemplo' });
  const rt = p.send(r.id).token;
  day(-7);
  p.publicView(rt, { countView: true });
  p.decline(rt, { reason: 'Fora do orçamento neste semestre. Podemos conversar de novo em março.' });

  day(-6);
  const m1 = p.create({ templateId: site.id, clientName: 'Renato Alves', clientCompany: 'Mercado Bom Preço', clientEmail: 'renato@bompreco.exemplo' });
  const m1t = p.send(m1.id).token;
  day(-5);
  p.publicView(m1t, { countView: true });
  day(-4);
  const m2 = p.newVersion(m1.id);
  p.update(m2.id, { items: [...SITE.items.slice(0, 2), { description: 'Publicação, domínio e Google Meu Negócio', quantity: 1, unitCents: 60000 }, { description: 'Catálogo de ofertas da semana (página extra)', quantity: 1, unitCents: 55000 }], sections: [...SITE.sections.slice(0, 2), { title: 'Escopo', body: `${SITE.sections[2].body}\n- **Página de ofertas da semana**, atualizada pela equipe do mercado` }, ...SITE.sections.slice(3)] });
  p.send(m2.id);
  out.versioned = m2.id;

  day(-3);
  const c = p.create({ templateId: site.id, clientName: 'Luciana Prado', clientCompany: 'Clínica Vida Plena', clientEmail: 'luciana@vidaplena.exemplo', validUntil: addDays(p.today(), 4) });
  const ct = p.send(c.id).token;
  day(-2, 11);
  p.publicView(ct, { countView: true });
  day(-1, 16);
  p.publicView(ct, { countView: true });
  out.open = c.id;

  day(0, 9);
  const n = p.create({ templateId: cons.id, clientName: 'Tiago Martins', clientCompany: 'Auto Center Pereira', clientEmail: 'tiago@autocenter.exemplo' });
  p.send(n.id);

  day(0, 9);
  const d = p.create({ title: 'Landing page para lançamento de curso', clientName: 'Marina Duarte', clientEmail: 'marina@exemplo.com', sections: [{ title: 'Apresentação', body: 'Olá, {{cliente}}! Segue a proposta da página de vendas do seu curso, com entrega em {{prazo}}.' }, { title: 'O que está incluído', body: '- Página única com seções de benefícios, módulos, depoimentos e perguntas\n- Integração com a plataforma de pagamento que você já usa\n- Versão para celular' }], items: [{ description: 'Landing page completa', quantity: 1, unitCents: 240000 }], timeline: [{ phase: 'Layout', weeks: 1 }, { phase: 'Desenvolvimento e publicação', weeks: 1 }], paymentTerms: 'À vista na aprovação, com 5% de desconto, ou 2× sem desconto.' });
  out.draft = d.id;
  clock.now = null;
  return out;
}
