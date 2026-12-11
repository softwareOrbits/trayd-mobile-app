export type InfoEntry = { label: string; value: string };
export type LineItemTag = 'VAN STOCK' | 'RECEIPT';
export type LineItem = { name: string; tag: LineItemTag; amount: string };
export type DayEntry = {
  label: string;
  sub: string;
  mine?: string;
  total?: string;
  active?: boolean;
};
export type PhotoTag = {
  label: string;
  uri?: string;
  id?: string;
  footnote?: string | null;
};
export type RosterMember = {
  name: string;
  confirmed: boolean;
  working?: boolean | null;
  time?: string | null;
};
