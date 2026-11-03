#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'));
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const args = process.argv.slice(2);

function printHelp() {
  console.log(`Atualiza dependências npm de ${packageJson.name} dentro das faixas do package.json.

Uso:
  npm run deps:update
  npm run deps:update -- --dry-run

Opções:
  --dry-run  Mostra atualizações disponíveis sem alterar arquivos ou pacotes instalados.
  --help     Mostra esta ajuda.`);
}

function checkNodeVersion() {
  const match = /^(\d+)\.x$/.exec(packageJson.engines?.node ?? '');
  if (!match) return;

  const requiredMajor = Number(match[1]);
  const currentMajor = Number(process.versions.node.split('.')[0]);
  if (currentMajor !== requiredMajor) {
    throw new Error(
      `Este projeto requer Node.js ${packageJson.engines.node}; a versão ativa é ${process.versions.node}. Ative a versão do projeto com nvm use e tente novamente.`,
    );
  }
}

function executeNpm(commandArgs, acceptedExitCodes = [0], { printOutput = true } = {}) {
  const result = spawnSync(npmCommand, commandArgs, {
    cwd: projectRoot,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    windowsHide: true,
  });

  if (result.error) {
    throw new Error(`Não foi possível executar npm: ${result.error.message}`);
  }

  if (!acceptedExitCodes.includes(result.status)) {
    const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    throw new Error(
      `npm ${commandArgs.join(' ')} falhou com código ${result.status}${output ? `:\n${output}` : '.'}`,
    );
  }

  if (printOutput) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  }

  return result;
}

function showPreview() {
  const result = executeNpm(['outdated', '--json'], [0, 1], { printOutput: false });
  if (result.stderr) process.stderr.write(result.stderr);

  let outdated;
  try {
    outdated = JSON.parse(result.stdout || '{}');
  } catch (error) {
    throw new Error(`O npm retornou uma prévia inválida: ${error.message}`, {
      cause: error,
    });
  }

  const packages = Object.entries(outdated);
  if (result.status === 1 && packages.length === 0) {
    throw new Error('O npm indicou falha na consulta, mas não retornou detalhes das dependências.');
  }

  const withinRange = packages.filter(([, versions]) => versions.current !== versions.wanted);
  const newerOutsideRange = packages.filter(
    ([, versions]) => versions.latest && versions.latest !== versions.wanted,
  );

  if (withinRange.length === 0) {
    console.log('As dependências instaladas já estão no máximo das faixas declaradas.');
  } else {
    console.log('Atualizações disponíveis dentro das faixas declaradas:');
    for (const [name, versions] of withinRange) {
      const current = versions.current ?? 'não instalada';
      const latestNote =
        versions.latest && versions.latest !== versions.wanted
          ? ` (última publicada: ${versions.latest})`
          : '';
      console.log(`- ${name}: ${current} → ${versions.wanted}${latestNote}`);
    }
  }

  if (newerOutsideRange.length > 0) {
    console.log('\nVersões mais recentes que exigem revisar a faixa no package.json:');
    for (const [name, versions] of newerOutsideRange) {
      console.log(`- ${name}: faixa ${versions.wanted}; última publicada ${versions.latest}`);
    }
  }

  console.log('\nPrévia concluída; nenhum arquivo ou pacote instalado foi alterado.');
}

function main() {
  if (args.includes('--help')) {
    printHelp();
    return;
  }

  if (args.some(argument => argument !== '--dry-run')) {
    throw new Error(`Opção desconhecida: ${args.find(argument => argument !== '--dry-run')}`);
  }

  checkNodeVersion();

  if (args.includes('--dry-run')) {
    showPreview();
    return;
  }

  console.log('Atualizando dependências dentro das faixas declaradas no package.json...');
  executeNpm(['update']);

  console.log('\nVerificando a árvore de dependências instalada...');
  executeNpm(['ls', '--depth=0']);
  console.log('\nAtualização concluída e árvore npm verificada.');
}

try {
  main();
} catch (error) {
  console.error(`Erro ao atualizar dependências: ${error.message}`);
  process.exitCode = 1;
}
