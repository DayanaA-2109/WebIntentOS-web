import type { FailureGroup, Metrics } from "@/lib/analytics";
import type { Filters, Transaction } from "@/types/workflow";
import FailureChart from "./FailureChart";
import FilterBar from "./FilterBar";
import MetricsCards from "./MetricsCards";
import Panel from "./Panel";
import TransactionTable from "./TransactionTable";

interface TransactionsViewProps {
  rows: Transaction[]; // already filtered
  totalCount: number;
  metrics: Metrics;
  groups: FailureGroup[];
  filters: Filters;
  onFiltersChange: (f: Filters) => void;
  reasons: string[];
  filtered: boolean;
}

export default function TransactionsView({
  rows,
  totalCount,
  metrics,
  groups,
  filters,
  onFiltersChange,
  reasons,
  filtered,
}: TransactionsViewProps) {
  return (
    <div className="space-y-6 px-4 py-6 sm:px-8">
      <FilterBar filters={filters} onChange={onFiltersChange} reasons={reasons} />
      <MetricsCards metrics={metrics} filtered={filtered} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel title="All transactions" hint={`${rows.length} of ${totalCount} match`}>
          <TransactionTable rows={rows} />
        </Panel>
        <Panel title="Why payments fail" hint="Matches current filters">
          <FailureChart groups={groups} />
        </Panel>
      </div>
    </div>
  );
}
