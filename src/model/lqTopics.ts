/**
 * The long-question topics (k-0841): the Past paper bank's LQ topics, the ~50 headings of the
 * public by-topic booklets (`docs/design/pastpaper-bank.md` § Long questions). **Generated**
 * by `scripts/sync-lq-topics.mjs` from the bank's `manifest.json` (`lq.topics`); do not edit
 * by hand. Keys are the bank's frozen topic ids (an LQ topic that is also an MCQ topic shares
 * its id); names may change. `edb` = the topic's `syllabus` codes (`model/topics.ts`), in
 * the list's own order (`syllabusOrder`).
 */

export interface LqTopicRow {
  key: string;
  en: string;
  zh: string;
  edb: readonly string[];
}

export const LQ_TOPIC_ROWS: readonly LqTopicRow[] = [
  { key: 'positive-normative-statements', en: 'Positive & Normative statements', zh: '實證性和規範性的陳述', edb: ['A.positive-normative'] },
  { key: 'economic-free-goods', en: 'Economic & Free Goods', zh: '免費物品和經濟物品', edb: ['A.scarcity'] },
  { key: 'opportunity-cost', en: 'Opportunity cost', zh: '機會成本', edb: ['A.scarcity'] },
  { key: 'interest', en: 'Interest', zh: '利息', edb: ['A'] },
  { key: 'three-basic-economic-problems', en: 'Three Basic Economic Problems', zh: '三個基本經濟問題', edb: ['A.basic-problems'] },
  { key: 'private-property-rights', en: 'Private Property Rights', zh: '私有產權', edb: ['A.basic-problems'] },
  { key: 'types-of-production', en: 'Types of Production', zh: '生產的種類', edb: ['B.production-types'] },
  { key: 'factors-of-production', en: 'Factors of Production', zh: '生產要素', edb: ['B.factors'] },
  { key: 'division-of-labour', en: 'Division of Labour', zh: '分工', edb: ['B.division-of-labour'] },
  { key: 'private-public-goods', en: 'Private & Public Goods', zh: '私用品及共用品', edb: ['B.goods'] },
  { key: 'consumer-producer-goods', en: 'Consumer & Producer Goods', zh: '生產者物品和消費品', edb: ['B.goods'] },
  { key: 'labour-productivity', en: 'Labour Productivity', zh: '勞動生產力', edb: ['B.factors'] },
  { key: 'labour-mobility', en: 'Labour Mobility', zh: '勞工流動性', edb: ['B.factors'] },
  { key: 'wage-payment-methods', en: 'Wage Payment Methods', zh: '工資支付方法', edb: ['B.factors'] },
  { key: 'law-of-diminishing-marginal-returns', en: 'Law of Diminishing Marginal Returns', zh: '邊際回報遞減定律', edb: ['B.costs'] },
  { key: 'economies-diseconomies-of-scale', en: 'Economies & Diseconomies of Scale', zh: '規模經濟和規模負經濟', edb: ['B.costs'] },
  { key: 'profit-maximization', en: 'Profit Maximization', zh: '利潤極大化', edb: ['B.objectives'] },
  { key: 'production-short-run-long-run', en: 'Production in Short Run & Long Run', zh: '短期與長期生產', edb: ['B.costs'] },
  { key: 'ownership-of-firms', en: 'Ownership of Firms', zh: '廠商的所有權', edb: ['B.ownership'] },
  { key: 'shares-bonds', en: 'Shares & Bonds', zh: '股票和債券', edb: ['B.ownership'] },
  { key: 'types-of-expansion', en: 'Types of Expansion', zh: '擴張與結合', edb: ['B'] },
  { key: 'basic-supply-demand', en: 'Basic Supply & Demand', zh: '需求與供應', edb: ['C.equilibrium'] },
  { key: 'relative-price', en: 'Relative Price', zh: '相對價格', edb: ['C.law-of-demand'] },
  { key: 'shortage-surplus', en: 'Shortage/Surplus', zh: '短缺與過剩', edb: ['C.equilibrium'] },
  { key: 'function-of-price', en: 'Function of Price', zh: '價格的功能', edb: ['C.price-functions'] },
  { key: 'elasticity', en: 'Elasticity', zh: '彈性', edb: ['C.ped', 'C.pes'] },
  { key: 'consumer-producer-surplus', en: 'Consumer/Producer Surplus', zh: '消費者盈餘及生產者盈餘', edb: ['C.surplus'] },
  { key: 'government-intervention', en: 'Government Intervention', zh: '政府干預', edb: ['C.intervention'] },
  { key: 'types-of-market-structures', en: 'Types of Market Structures', zh: '市場結構', edb: ['D.structure'] },
  { key: 'efficiency', en: 'Efficiency', zh: '效率', edb: ['E.efficiency'] },
  { key: 'externalities', en: 'Externalities', zh: '界外效應', edb: ['E.efficiency'] },
  { key: 'equity', en: 'Equity', zh: '公平', edb: ['E.equity'] },
  { key: 'gdp-gnp-gni', en: 'GDP & GNP/GNI', zh: '本地生產總值 & 國民生產總值/本地居民總收入', edb: ['F.national-income'] },
  { key: 'real-nominal-gdp', en: 'Real/Nominal GDP', zh: '名義本地生產總值及實質本地生產總值', edb: ['F.national-income', 'F.price-level'] },
  { key: 'adas', en: 'ADAS', zh: '總需求與總供應', edb: ['G'] },
  { key: 'business-cycle', en: 'Business Cycle', zh: '經濟周期', edb: ['I.cycles'] },
  { key: 'money', en: 'Money', zh: '貨幣', edb: ['H.money'] },
  { key: 'balance-sheet', en: 'Balance Sheet', zh: '資產負債表', edb: ['H.banks'] },
  { key: 'unemployment', en: 'Unemployment', zh: '失業', edb: ['I.unemployment'] },
  { key: 'inflation-deflation', en: 'Inflation/Deflation', zh: '通貨膨脹和通貨緊縮', edb: ['I.inflation'] },
  { key: 'nominal-real-interest-rate', en: 'Nominal/Real Interest Rate', zh: '名義利率和實質利率', edb: ['I.inflation'] },
  { key: 'fiscal-monetary-policies', en: 'Fiscal/Monetary Policies', zh: '財政政策與貨幣政策', edb: ['I.fiscal', 'I.monetary'] },
  { key: 'quantity-theory-of-money', en: 'Quantity Theory of Money', zh: '貨幣數量論', edb: ['I.inflation'] },
  { key: 'tax', en: 'Tax', zh: '稅項', edb: ['I.fiscal'] },
  { key: 'in-trade', en: 'In-trade', zh: '國際貿易', edb: ['J.trade'] },
  { key: 'trade-barriers', en: 'Trade Barriers', zh: '貿易障礙', edb: ['J.trade'] },
  { key: 'balance-of-payment', en: 'Balance of Payment', zh: '國際收支平衡表', edb: ['J.bop'] },
  { key: 'exchange-rate', en: 'Exchange Rate', zh: '匯率', edb: ['J.exchange-rate'] },
  { key: 'elective-1', en: 'Elective 1', zh: '選修單元一', edb: ['EL1'] },
  { key: 'elective-2', en: 'Elective 2', zh: '貿易理論之延伸、經濟增長及發展', edb: ['EL2'] },
];
