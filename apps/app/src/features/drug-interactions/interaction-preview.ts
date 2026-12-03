export interface InteractionPreviewExample {
  readonly slugs: readonly [string, string];
  readonly label: string;
}

export const PRIMARY_INTERACTION_EXAMPLE: InteractionPreviewExample = {
  slugs: ['варфарин', 'ибупрофен'],
  label: 'Варфарин + Ибупрофен',
};

export const EXTRA_INTERACTION_EXAMPLES: readonly InteractionPreviewExample[] = [
  {
    slugs: ['симвастатин', 'кларитромицин'],
    label: 'Симвастатин + Кларитромицин',
  },
  {
    slugs: ['омепразол', 'клопидогрел'],
    label: 'Омепразол + Клопидогрел',
  },
];

/**
 * The placeholder preview appears only when the workspace has no chosen or unresolved drugs, is
 * not resolving URL names, and the user has not typed anything into the drug input yet.
 */
export function shouldShowInteractionPreview(state: {
  readonly itemCount: number;
  readonly unresolvedCount: number;
  readonly resolving: boolean;
  readonly query: string;
}): boolean {
  return (
    state.itemCount === 0 &&
    state.unresolvedCount === 0 &&
    !state.resolving &&
    state.query.trim().length === 0
  );
}
