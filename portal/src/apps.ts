// The apps the portal lists. An app's datasets are the user's completed datasets made by one of
// its Cirro processes; each opens in Cirro, where the dataset's web viewer shows it.
export type PortalApp = {
  slug: string;
  name: string;
  summary: string;
  processIds: string[];
  /** Shown instead of a dataset list while no Cirro process makes the app's datasets. */
  pending?: string;
};

export const APPS: PortalApp[] = [
  {
    slug: 'expression-studio',
    name: 'Expression Studio',
    summary: 'Differential expression results from the IGC: volcano plots, heatmaps, gene lists and pathways.',
    processIds: [],
    pending: 'Expression Studio datasets will show here once the IGC pipeline that builds them is registered in Cirro.',
  },
  {
    slug: 'sleap',
    name: 'Track Animal Poses (SLEAP)',
    summary: 'Pose tracking on your videos, played back with the skeletons drawn on them.',
    processIds: ['salk-airc-sleap'],
  },
  {
    slug: 'sleap-train',
    name: 'Train Pose Model (SLEAP)',
    summary: 'Pose models trained on your labeled frames, with their training and validation loss.',
    processIds: ['salk-airc-sleap-train'],
  },
  {
    slug: 'dda',
    name: 'Delay Differential Analysis (DDALAB)',
    summary: 'DDA on EEG and other recordings, drawn as channel-by-time heatmaps.',
    processIds: ['salk-airc-ddalab'],
  },
];
