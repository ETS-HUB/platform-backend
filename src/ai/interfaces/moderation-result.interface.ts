export interface ModerationResult {
  flagged: boolean;
  categories: {
    hate: boolean;
    harassment: boolean;
    sexual: boolean;
    violence: boolean;
    selfHarm: boolean;
  };
  categoryScores: Record<string, number>;
}
