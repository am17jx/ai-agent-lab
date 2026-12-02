const { execFile } = require('child_process');

function askClaude(prompt) {
  return new Promise((resolve, reject) => {
    execFile(
      'claude',
      ['-p', prompt, '--output-format', 'json'],
      { maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        const data = JSON.parse(stdout);
        resolve(data.result);
      }
    );
  });
}

module.exports = { askClaude };
