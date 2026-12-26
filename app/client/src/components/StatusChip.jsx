const TONE = {
  open: 'chip', pending: 'chip chip-amber', accepted: 'chip', sold_out: 'chip chip-grey',
  closed: 'chip chip-grey', rejected: 'chip chip-red', withdrawn: 'chip chip-grey',
};
const LABEL = { sold_out: 'Sold out' };

export default function StatusChip({ status }) {
  return <span className={TONE[status] ?? 'chip chip-grey'}>{LABEL[status] ?? status.charAt(0).toUpperCase() + status.slice(1)}</span>;
}
