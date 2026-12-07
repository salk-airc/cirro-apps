export type Prediction = {
  id: string;
  control: string;
  perturbation: string;
  type: string;
  view: string;
  upGenes: number;
  downGenes: number;
  tokens: number;
  finished: boolean;
  seconds: number;
  meanAbsLfc: number | null;
  topUp: string[];
  topDown: string[];
};

export type Index = {
  title: string;
  settings: Record<string, string | number | null>;
  controls: { name: string; cells: number }[];
  warnings: string[];
  genes: number;
  generateSeconds: number;
  generatedTokens: number;
  versions: Record<string, string>;
  predictions: Prediction[];
};

export type GeneRow = {
  gene: string;
  lfc: number | null;
  sd: number | null;
  control: number | null;
  predicted: number | null;
  /** Position in the model's first sample: +n is the nth upregulated residual gene, -n the nth down. */
  modelRank: number | null;
};

export type View = {
  id: string;
  up: GeneRow[];
  down: GeneRow[];
  modelUp: string[];
  modelDown: string[];
  perturbationText: string;
  samples: { text: string; tokens: number; finished: boolean }[];
};

export type Compare = { genes: string[]; predictions: string[]; labels: string[]; lfc: (number | null)[][] };
