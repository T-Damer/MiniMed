import { completeDraftPoint } from 'scripts/compile-kr-briefings';

// Keep private selections on stdin. Only the compiler's rejection decisions leave this process.
const selections: { text: string; quote: string }[] = await Bun.stdin.json();
console.log(JSON.stringify(selections.map((point) => completeDraftPoint(point) === null)));
