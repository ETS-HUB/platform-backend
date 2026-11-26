export interface AdminCostReport {
  startDate: Date;
  endDate: Date;
  totalCost: number;
  totalUsers: number;
  topSpenders: Array<{
    userId: string;
    userEmail: string;
    cost: number;
    tokens: number;
  }>;
  dailyTrends: Array<{
    date: string;
    cost: number;
    operations: number;
  }>;
  byOperationType: {
    generation: {
      cost: number;
      count: number;
    };
    chat: {
      cost: number;
      count: number;
    };
  };
}
