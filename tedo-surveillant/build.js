// Copie le script téléphone (../tedo-mobile/tedo-assistant.user.js) dans userscript.js pour le servir en ligne.
import { readFileSync, writeFileSync } from 'node:fs';
const src = readFileSync(new URL('../tedo-mobile/tedo-assistant.user.js', import.meta.url), 'utf8');
const mock = readFileSync(new URL('../tedo-assistant/mock/index.html', import.meta.url), 'utf8')
  .replace("SITE DE DÉMONSTRATION LOCAL : copie d'entraînement, rien n'est envoyé à TEDO.", "SITE D'ENTRAÎNEMENT : copie du formulaire TEDO, rien n'est envoyé à TEDO.");
writeFileSync(new URL('./userscript.js', import.meta.url), '// Fichier généré par build.js : ne pas modifier.\nexport default ' + JSON.stringify(src) + ';\nexport const MOCK_HTML = ' + JSON.stringify(mock) + ';\n');
console.log('userscript.js généré (' + src.length + ' caractères).');
