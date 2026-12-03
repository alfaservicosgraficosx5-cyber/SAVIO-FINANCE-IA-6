# Prompt para sua IA: cartões da tela "Salários e Evolução da Renda" como atalhos

Resposta curta à sua pergunta: **sim, dá para clicar nos cartões da imagem e eles levarem direto ao assunto**. Hoje eles são só informação (`<div className="sf-card">` sem clique). O prompt abaixo transforma cada cartão em atalho. Nada foi aplicado no seu repositório: são só instruções e código para a sua IA.

Cole tudo a partir de "Você é um engenheiro sênior".

---

Você é um engenheiro sênior de React 19, TypeScript e Tailwind CSS v4. Trabalhe no repositório SAVIO-FINANCE-IA (Sávio Finanças), na tela de salários (`src/components/salary/`). Transforme os cartões do painel "Visão geral" em **atalhos clicáveis** que levam à área relacionada. Não altere cálculos, importação, backup nem as outras telas. Antes de editar, leia `SalaryDashboard.tsx` e `SalaryView.tsx` e mostre um plano curto; depois implemente e rode `npm run lint` e `npm test`.

## Contexto (já verificado no código)
- `SalaryDashboard.tsx` recebe `onGoToArea: (area: 'monthly' | 'sources' | 'adjustments' | 'extras' | 'reports') => void`. Não existe destino `'evolution'` nem como passar um mês.
- `SalaryView.tsx` usa `type SalaryAreaTab` (inclui `overview`, `sources`, `monthly`, `evolution`, `adjustments`, `extras`, `reports`), `setAreaTab` e `setSelectedMonth`. Na chamada atual: `onGoToArea={(target) => setAreaTab(target)}`.
- A tabela "Histórico mensal" (`SalaryTable.tsx`) já destaca em verde o cabeçalho do mês igual a `selectedMonth`. Então basta mudar `selectedMonth` antes de abrir a aba.
- Os cartões são `div.sf-card` (8 de resumo) e 4 caixas internas da "Composição da renda". `summary.highestMonth` e `summary.lowestMonth` têm `{ month, label, total }`.

## Mapa de atalhos

| Cartão | Destino | Detalhe |
|---|---|---|
| Recebido no mês | `monthly` | Mantém o mês selecionado |
| Total recebido em {ano} | `evolution` | |
| Média mensal ({ano}) | `evolution` | |
| Fontes ativas · Conciliação | `sources` | |
| Última renda mensal realizada | `monthly` | Seleciona o mês de `latestReceivedMonth` |
| Maior renda mensal | `monthly` | Seleciona `summary.highestMonth.month` |
| Menor renda mensal | `monthly` | Seleciona `summary.lowestMonth.month` |
| Crescimento vs ano anterior | `evolution` | Só clicável se houver comparação com o ano anterior |
| Renda recorrente recebida | `monthly` | |
| Renda extraordinária recebida | `monthly` | |
| Previsto e a confirmar | `monthly` | |
| Empréstimos (isolados da renda) | `extras` | |

Cartões sem dado (valor "—" ou "Sem lançamentos recebidos") **não** viram atalho: ficam estáticos, sem cursor de clique.

## Passo 1: criar `src/components/salary/SalaryKpiCard.tsx`

```tsx
import React from 'react';
import { ChevronRight } from 'lucide-react';

interface SalaryKpiCardProps {
  /** Texto lido por leitores de tela, ex.: "Abrir histórico mensal de Jul" */
  ariaLabel?: string;
  /** Sem onClick, o cartão é só informativo (sem cursor de clique) */
  onClick?: () => void;
  /** Classes do contêiner (padding, espaçamento) */
  className?: string;
  children: React.ReactNode;
}

/**
 * Cartão do painel de salários. Com onClick vira atalho acessível
 * (teclado Enter/Espaço, foco visível, seta indicando destino).
 */
export function SalaryKpiCard({ ariaLabel, onClick, className = '', children }: SalaryKpiCardProps) {
  if (!onClick) {
    return <div className={`sf-card ${className}`}>{children}</div>;
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={ariaLabel}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`sf-card-interactive group relative cursor-pointer text-left outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${className}`}
    >
      {children}
      <ChevronRight
        size={16}
        aria-hidden="true"
        className="absolute bottom-3 right-3 text-[#94A3B8] opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </div>
  );
}
```

Observação: `.sf-card-interactive` já existe em `src/index.css` (mesmo visual de `.sf-card`, com realce de borda e sombra ao passar o mouse, claro e escuro). Não crie CSS novo.

## Passo 2: `SalaryDashboard.tsx`

1. Importe: `import { SalaryKpiCard } from './SalaryKpiCard';`
2. Troque o tipo da prop e adicione o tipo de destino:

```ts
export type SalaryOverviewArea =
  | 'monthly'
  | 'sources'
  | 'evolution'
  | 'adjustments'
  | 'extras'
  | 'reports';

interface SalaryDashboardProps {
  // ...demais props iguais
  onGoToArea: (area: SalaryOverviewArea, opts?: { month?: number }) => void;
}
```

3. Troque cada `<div className="sf-card p-5 space-y-1.5">` e `<div className="sf-card p-4">` dos 8 cartões por `SalaryKpiCard`, **mantendo o conteúdo interno igual**. Exemplos:

```tsx
{/* Recebido no mês */}
<SalaryKpiCard
  className="p-5 space-y-1.5"
  ariaLabel={`Abrir histórico mensal de ${String(selectedMonth).padStart(2, '0')}/${selectedYear}`}
  onClick={() => onGoToArea('monthly', { month: selectedMonth })}
>
  {/* conteúdo atual do cartão */}
</SalaryKpiCard>

{/* Total recebido em {ano} e Média mensal */}
<SalaryKpiCard className="p-5 space-y-1.5" ariaLabel="Abrir evolução anual" onClick={() => onGoToArea('evolution')}>
  {/* conteúdo atual */}
</SalaryKpiCard>

{/* Fontes ativas · Conciliação */}
<SalaryKpiCard className="p-5 space-y-1.5" ariaLabel="Abrir cadastro de salários" onClick={() => onGoToArea('sources')}>
  {/* conteúdo atual */}
</SalaryKpiCard>

{/* Última renda mensal realizada: só clicável se existir mês recebido */}
<SalaryKpiCard
  className="p-4"
  ariaLabel="Abrir histórico mensal do último mês recebido"
  onClick={
    latestReceivedMonth
      ? () => onGoToArea('monthly', { month: latestReceivedMonth.month })
      : undefined
  }
>
  {/* conteúdo atual */}
</SalaryKpiCard>

{/* Maior renda mensal */}
<SalaryKpiCard
  className="p-4"
  ariaLabel={summary.highestMonth ? `Abrir histórico mensal de ${summary.highestMonth.label}` : undefined}
  onClick={
    summary.highestMonth
      ? () => onGoToArea('monthly', { month: summary.highestMonth!.month })
      : undefined
  }
>
  {/* conteúdo atual */}
</SalaryKpiCard>

{/* Menor renda mensal: mesmo padrão com summary.lowestMonth */}

{/* Crescimento vs ano anterior: só clicável com comparação disponível */}
<SalaryKpiCard
  className="p-4"
  ariaLabel="Abrir evolução anual"
  onClick={previousYearComparison ? () => onGoToArea('evolution') : undefined}
>
  {/* conteúdo atual */}
</SalaryKpiCard>
```

Se `latestReceivedMonth` não tiver o campo `month` (o item vem de `buildMonthlyEvolutionSeries`), confira o tipo em `src/utils/salaryCalculations.ts` e use o campo numérico do mês (1 a 12); se não existir, adicione-o ao item da série sem mudar os demais campos.

4. Nas 4 caixas da "Composição da renda" (as `div` com `rounded-xl bg-[#F8FAFC] ... border`), troque o contêiner por `SalaryKpiCard`-equivalente **com a mesma aparência**, ou, mais simples, envolva cada caixa com `role="button" tabIndex={0}`, `onClick`, `onKeyDown` (Enter/Espaço) e as classes `cursor-pointer transition-colors hover:border-[#CBD5E1] dark:hover:border-slate-600 focus-visible:ring-2 focus-visible:ring-emerald-500`. Destinos: recorrente, extraordinária e "Previsto e a confirmar" → `onGoToArea('monthly')`; "Empréstimos" → `onGoToArea('extras')`.

## Passo 3: `SalaryView.tsx`

Troque a chamada atual `onGoToArea={(target) => setAreaTab(target)}` por:

```tsx
onGoToArea={(target, opts) => {
  if (opts?.month) setSelectedMonth(opts.month);
  setAreaTab(target);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}}
```

`target` já é aceito por `SalaryAreaTab` (todos os destinos existem lá). Se o TypeScript reclamar, ajuste só o tipo da prop em `SalaryDashboard`, não o de `SalaryAreaTab`.

## Critérios de aceite
- Clicar em "Recebido no mês" abre o Histórico mensal com o mesmo mês destacado em verde.
- Clicar em "Maior renda mensal" abre o Histórico mensal já no mês exibido no cartão (por exemplo, Jul).
- "Total recebido" e "Média mensal" abrem a Evolução anual; "Fontes ativas" abre o Cadastro de salários; "Empréstimos" abre Outras fontes de renda.
- Cartões sem dado (valor "—") não mostram cursor de clique nem seta.
- Funciona por teclado (Tab, depois Enter ou Espaço), com anel de foco verde visível, nos temas claro e escuro.
- Passar o mouse mostra a seta no canto do cartão e realça a borda.
- Em celular (toque), o cartão responde ao toque sem exigir duplo clique.
- Nenhum cálculo muda; `npm run lint` e `npm test` sem novos erros; liste os arquivos alterados ao final.

## Regras
- Não use `<a>` nem navegação por URL: a troca de aba é por estado (`setAreaTab`).
- Não altere o conteúdo, os textos nem as cores dentro dos cartões.
- Não crie CSS global novo: use `.sf-card-interactive` e utilitários do Tailwind.
