import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { RequestDock } from '../Requests';
import type { RequestCard } from '../types';

const card = (member: string): RequestCard => ({
  id: 'r', type: 'permission', tool: 'Bash', kind: 'command', view: { command: 'npm test', title: 'Run the tests' }, always: null, at: 1, member: { id: 'm', name: member },
});

test('اسم العضو معزول لوحده: النقطة اللي بعده تتبع اتجاه الجملة، مو اتجاه الاسم', () => {
  const html = renderToStaticMarkup(<RequestDock requests={[card('coupons-dev')]} onDecide={async () => {}} />);
  expect(html).toMatch(/<bdi[^>]*>coupons-dev<\/bdi>/);
});
