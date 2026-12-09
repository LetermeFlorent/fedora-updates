import Gio from 'gi://Gio';

Gio._promisify(Gio.DataInputStream.prototype, 'read_line_async');
const {stream} = await import('../backend.js');

const lines = [];
const result = await stream(['sh', '-c', 'printf "Updating 1/7\\342\\200\\246\\nold\\rUpdating 2/7\\342\\200\\246\\n\\377bad\\n"; exit 3'], t => lines.push(t));
const expected = JSON.stringify(['Updating 1/7…', 'Updating 2/7…', '�bad']);
const ok = JSON.stringify(lines) === expected && result.status === 3;
print(ok ? 'all passed' : `failed: ${JSON.stringify(lines)} ${result}`);
