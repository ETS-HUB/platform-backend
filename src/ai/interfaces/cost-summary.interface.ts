export interface CostSummary {
  userId: string;
  startDate: Date;
  endDate: Date;
  totalCost: number;
  totalTokens: number;
  byOperationType: {
    generation: {
      cost: number;
      tokens: number;
      count: number;
    };
    chat: {
      cost: number;
      tokens: number;
      count: number;
    };
  };
}
