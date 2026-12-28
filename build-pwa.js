'use strict';
/**
 * GestioneTralci PWA - Script di compilazione e pubblicazione
 * Progetto 100% autonomo: compila e copia i sorgenti da /src a /docs (servita da GitHub Pages o server statico).
 */
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'docs');

if (!fs.existsSync(SRC)) {
  console.error('❌ Cartella src non trovata!');
  process.exit(1);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

function copyRecursive(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir)) {
    const srcPath = path.join(srcDir, entry);
    const destPath = path.join(destDir, entry);
    const stat = fs.statSync(srcPath);
    if (stat.isDirectory()) {
      copyRecursive(srcPath, destPath);
    } else if (stat.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

copyRecursive(SRC, OUT);

// Assicura file .nojekyll per GitHub Pages
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');

console.log('✅ PWA generata con successo in /docs (' + fs.readdirSync(OUT).length + ' voci root):');
fs.readdirSync(OUT).forEach(f => console.log('  -', f));

