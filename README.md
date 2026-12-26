# Laboratório da Virada

Simulação, análise estatística e geração de jogos da Mega-Sena. React 19, TypeScript estrito, Tailwind CSS 4 e Web Workers.

```bash
npm install
npm run dev        # desenvolvimento
npm test           # 28 testes do motor
npm run build      # dist/index.html, arquivo único que abre sem servidor
```

## Publicação

Cada push na `main` roda os testes, faz o build e publica em
https://fernanddes2.github.io/plataforma-de-simulacao-da-mega-sena/ (`.github/workflows/pages.yml`).
Requer Settings > Pages > Source: GitHub Actions.

## Arquitetura

```
src/engine/        motor puro, sem dependência de React
  rng.ts           PCG32, Mulberry32, CSPRNG; amostragem sem viés
  math.ts          combinatória, distribuição exata da soma, χ², Wilson, Cholesky
  history.ts       leitura de CSV/JSON, base sintética
  structure.ts     métricas do volante, entropia, filtros rígidos
  models.ts        frequência, Markov, co-ocorrência, Bayes com decaimento
  cluster.ts       k-means++ sobre o perfil dos sorteios
  popularity.ts    anti-divisão calibrado com ganhadores reais
  montecarlo.ts    simulação com convergência e intervalos de confiança
  wheel.ts         fechamentos: guloso incremental + destruição e reconstrução
  generator.ts     ensemble ponderado, carteira gulosa e recozimento simulado
  backtest.ts      histórico ou simulado, contra 300 carteiras aleatórias
src/worker/        protocolo tipado e hook useJob (progresso e cancelamento)
src/ui/            controles, gráficos SVG, volante, exportação
src/views/         uma tela por seção
src/data/          histórico dos concursos 1 a 3099
```

## Dados

`src/data/megasena.csv` cobre 11/03/1996 a 15/12/2026, obtido em 26/12/2026 de um espelho público
(`loteriascaixa-api.herokuapp.com`), não diretamente da Caixa. Para atualizar, importe um CSV ou JSON na seção Dados.

## Premissas

- Popularidade: regressão ridge sobre o número de quadras por real arrecadado, normalizado por mediana móvel.
- Penalidades para progressões, linhas, colunas e diagonais inteiras são definidas à mão: esses padrões quase nunca saem e não podem ser medidos.
- Preço das apostas antes de 2009 no backtest é aproximado.
- Cenário padrão: volume de apostas da Virada de 2025 (R$ 3,05 bi) e prêmio de R$ 1 bi.

## Licença

[MIT](LICENSE)
