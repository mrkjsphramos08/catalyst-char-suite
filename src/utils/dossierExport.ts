/**
 * Single-Source Sample Dossier Export Serializers (Markdown & CSV).
 *
 * Strictly consumes `SampleDossierReport` so exported files match the
 * on-screen Sample Dossier report word-for-word and digit-for-digit.
 */

import type { DossierRow, SampleDossierReport } from './dossierReport';
export { sanitizeFilename } from './plotExport';

export function formatDossierRowDisplayValue(row: DossierRow): string {
  if (row.status === 'ok' && row.value !== null) {
    return row.uncertainty ? `${row.value} ${row.uncertainty}` : row.value;
  }
  if (row.status === 'not_applicable') {
    return row.note ? `N/A (${row.note})` : 'N/A';
  }
  return 'Not run';
}

export function dossierToMarkdown(
  report: SampleDossierReport,
  options?: { includeMethods?: boolean }
): string {
  const includeMethods = options?.includeMethods ?? true;
  const { sampleMetadata: meta, mixedMaterial } = report;

  const lines: string[] = [
    `# PhaseLab Sample Characterization Dossier — ${meta.sampleName}`,
    '',
    `- **Software:** ${report.softwareVersion}`,
    `- **Generated At:** ${report.generatedAt}`,
    `- **Sample Name:** ${meta.sampleName}`,
    `- **Chemical Formula:** ${meta.formula.trim() || 'Not specified'}`,
    `- **Operator:** ${meta.operator.trim() || 'Not specified'}`,
    `- **Date:** ${meta.date}`,
  ];

  if (meta.notes.trim()) {
    lines.push(`- **Characterization Notes:** ${meta.notes.trim().replace(/\n+/g, ' ')}`);
  }

  if (mixedMaterial.isMixed && mixedMaterial.warningMessage) {
    lines.push('', `> **Mixed-Material Notice:** ${mixedMaterial.warningMessage}`);
  }

  lines.push('');

  for (const section of report.sections) {
    lines.push(
      `## ${section.title}`,
      `**Dataset:** ${section.datasetName} · **Source:** ${section.sourceBadgeLabel}`,
      ''
    );

    const headers = includeMethods
      ? ['Parameter', 'Value', 'Unit', 'Method / Model', 'Status']
      : ['Parameter', 'Value', 'Unit', 'Status'];

    const tableRows = section.rows.map((r) => {
      const val = formatDossierRowDisplayValue(r).replace(/\|/g, '/');
      const statusStr =
        r.status === 'ok' ? 'OK' : r.status === 'not_applicable' ? 'N/A' : 'Not run';
      return includeMethods
        ? [r.parameter.replace(/\|/g, '/'), val, r.unit, r.method.replace(/\|/g, '/'), statusStr]
        : [r.parameter.replace(/\|/g, '/'), val, r.unit, statusStr];
    });

    const colWidths = headers.map((h, i) =>
      Math.max(h.length, ...tableRows.map((row) => row[i].length))
    );
    const padRow = (cols: string[]) =>
      `| ${cols.map((c, i) => c.padEnd(colWidths[i], ' ')).join(' | ')} |`;

    lines.push(padRow(headers));
    lines.push(`| ${colWidths.map((w) => '-'.repeat(w)).join(' | ')} |`);
    for (const row of tableRows) {
      lines.push(padRow(row));
    }
    lines.push('', `*${section.figureCaption}*`, '');
  }

  if (includeMethods && report.reproducibilityParams.length > 0) {
    lines.push('## Appendix B — Reproducibility Parameter Snapshot', '');
    lines.push('| Module | Parameter | Active Setting |');
    lines.push('| ------ | --------- | -------------- |');
    for (const p of report.reproducibilityParams) {
      lines.push(
        `| ${p.moduleLabel} | ${p.key.replace(/\|/g, '/')} | ${p.value.replace(/\|/g, '/')} |`
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

function escapeCsvCell(val: string): string {
  if (/[",\n\r]/.test(val)) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function dossierToCsv(report: SampleDossierReport): string {
  const { sampleMetadata: meta, mixedMaterial } = report;
  const lines: string[] = [
    `# Software,${escapeCsvCell(report.softwareVersion)}`,
    `# Generated At,${escapeCsvCell(report.generatedAt)}`,
    `# Sample Name,${escapeCsvCell(meta.sampleName)}`,
    `# Chemical Formula,${escapeCsvCell(meta.formula.trim() || 'Not specified')}`,
    `# Operator,${escapeCsvCell(meta.operator.trim() || 'Not specified')}`,
    `# Date,${escapeCsvCell(meta.date)}`,
    ...(meta.notes.trim()
      ? [`# Notes,${escapeCsvCell(meta.notes.trim().replace(/\r?\n/g, ' '))}`]
      : []),
    ...(mixedMaterial.isMixed && mixedMaterial.warningMessage
      ? [`# Mixed-Material Warning,${escapeCsvCell(mixedMaterial.warningMessage)}`]
      : []),
    'Module,Parameter,Value,Uncertainty,Unit,Method / Model,Status,Dataset,Source',
  ];

  for (const section of report.sections) {
    for (const r of section.rows) {
      const valueCell =
        r.status === 'ok' && r.value !== null
          ? r.value
          : r.status === 'not_applicable'
          ? r.note
            ? `N/A (${r.note})`
            : 'N/A'
          : 'Not run';
      lines.push(
        [
          section.shortTitle,
          r.parameter,
          valueCell,
          r.uncertainty ?? '',
          r.unit,
          r.method,
          r.status,
          section.datasetName,
          section.sourceBadgeLabel,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  lines.push('', '# Reproducibility Parameter Snapshot', 'Module,Setting,Value');
  for (const p of report.reproducibilityParams) {
    lines.push([p.moduleLabel, p.key, p.value].map(escapeCsvCell).join(','));
  }

  return lines.join('\n');
}
