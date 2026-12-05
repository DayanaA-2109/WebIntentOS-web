import type { ViewId } from "@/types/workflow";

export interface NavItem {
  id: ViewId;
  label: string;
  title: string;
  subtitle: string;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    title: "Overview",
    subtitle: "Payment health at a glance",
  },
  {
    id: "transactions",
    label: "Transactions",
    title: "Transactions",
    subtitle: "Every payment, with filters and failure reasons",
  },
  {
    id: "reports",
    label: "Reports",
    title: "Reports",
    subtitle: "Reports prepared from your investigations",
  },
  {
    id: "webintentos",
    label: "WebIntentOS",
    title: "WebIntentOS",
    subtitle: "Plans, permissions, recovery and the audit trail",
  },
];

export const EXAMPLE_PROMPTS = [
  "Find failed transactions above ₹5,000, identify the main failure reason and prepare a report",
  "Analyze all failed transactions",
  "Delete all failed transactions",
];
