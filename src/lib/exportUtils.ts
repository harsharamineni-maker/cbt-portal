import { SubmissionDocument, TestDocument } from './types';

export interface RankedSubmission extends SubmissionDocument {
  rank: number;
}

export function rankSubmissions(submissions: SubmissionDocument[]): RankedSubmission[] {
  const sorted = [...submissions].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
    return (a.timeTakenSeconds || 0) - (b.timeTakenSeconds || 0);
  });

  return sorted.map((s, idx) => ({
    ...s,
    rank: idx + 1,
  }));
}

function getSubjectsFromTest(test: TestDocument): string[] {
  return Array.from(new Set((test.questions || []).map((q) => q.subject || 'General')));
}

function getSubjectScore(sub: SubmissionDocument, subject: string): number {
  const found = (sub.subjectBreakdown || []).find((s) => s.subject === subject);
  return found ? found.score : 0;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
      return [r, g, b];
    }
  }
  return [15, 23, 42];
}

export async function downloadRankListPdf(
  test: TestDocument,
  ranked: RankedSubmission[]
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const autoTableModule = await import('jspdf-autotable');
  const autoTable = autoTableModule.default;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const [r, g, b] = hexToRgb(test.primaryColor || '#4f46e5');

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 88, 'F');
  doc.setFillColor(r, g, b);
  doc.rect(0, 84, pageWidth, 4, 'F');

  let textStartX = 36;
  if (test.instituteLogo) {
    try {
      const format = test.instituteLogo.startsWith('data:image/webp')
        ? 'WEBP'
        : test.instituteLogo.startsWith('data:image/png')
        ? 'PNG'
        : 'JPEG';
      doc.addImage(test.instituteLogo, format, 36, 18, 50, 50);
      textStartX = 100;
    } catch {
      // Skip logo if jsPDF rejects format
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.setFont('helvetica', 'bold');
  doc.text(test.instituteName || 'Coaching Institute', textStartX, 40);

  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(`${test.title} — Official Rank List`, textStartX, 58);

  const dateStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  doc.setFontSize(9);
  doc.text(`Published: ${dateStr}  |  Preset: ${(test.examPreset || 'CUSTOM').replace('_', ' ')}`, textStartX, 74);

  // Batch Summary Bar
  const totalStudents = ranked.length;
  const maxScore = ranked[0]?.maxScore ?? (test.questions || []).length * (test.markingScheme?.correct ?? 4);
  const avgScore =
    totalStudents > 0
      ? (ranked.reduce((sum, s) => sum + s.score, 0) / totalStudents).toFixed(1)
      : '0';
  const highest = totalStudents > 0 ? ranked[0].score : 0;
  const avgAcc =
    totalStudents > 0
      ? Math.round(ranked.reduce((sum, s) => sum + s.accuracy, 0) / totalStudents)
      : 0;

  doc.setFillColor(248, 250, 252);
  doc.roundedRect(36, 102, pageWidth - 72, 42, 6, 6, 'F');
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(36, 102, pageWidth - 72, 42, 6, 6, 'S');

  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  const colW = (pageWidth - 72) / 4;
  const summaryPairs = [
    ['Students', String(totalStudents)],
    ['Highest Score', `${highest} / ${maxScore}`],
    ['Batch Average', `${avgScore}`],
    ['Avg Accuracy', `${avgAcc}%`],
  ];
  summaryPairs.forEach(([label, val], idx) => {
    const cx = 36 + colW * idx + colW / 2;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(label, cx, 119, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(val, cx, 134, { align: 'center' });
  });

  // Table
  const subjects = getSubjectsFromTest(test);
  const head = [
    [
      'Rank',
      'Student Name',
      'Roll No',
      ...subjects.map((sub) => (sub.length > 6 ? sub.slice(0, 4).toUpperCase() : sub)),
      'Score',
      'Acc %',
    ],
  ];

  const body = ranked.map((s) => [
    `#${s.rank}`,
    s.studentName || 'Student',
    s.rollNumber || '—',
    ...subjects.map((sub) => String(getSubjectScore(s, sub))),
    `${s.score}/${s.maxScore}`,
    `${s.accuracy}%`,
  ]);

  autoTable(doc, {
    startY: 160,
    head,
    body,
    theme: 'grid',
    margin: { left: 36, right: 36 },
    headStyles: {
      fillColor: [r, g, b],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9,
      halign: 'center',
    },
    bodyStyles: {
      fontSize: 8.5,
      textColor: [30, 41, 59],
      valign: 'middle',
    },
    columnStyles: {
      0: { halign: 'center', fontStyle: 'bold', cellWidth: 40 },
      1: { halign: 'left' },
      2: { halign: 'center', cellWidth: 68 },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  const safeFileName = (test.title || 'rank-list')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  doc.save(`${safeFileName}-rank-list.pdf`);
}

export function buildWhatsAppRankMessage(
  test: TestDocument,
  ranked: RankedSubmission[]
): string {
  const dateStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const total = ranked.length;
  const maxScore = ranked[0]?.maxScore ?? (test.questions || []).length * (test.markingScheme?.correct ?? 4);
  const avgScore =
    total > 0 ? (ranked.reduce((s, r) => s + r.score, 0) / total).toFixed(1) : '0';
  const highest = total > 0 ? ranked[0].score : 0;

  const lines: string[] = [
    `*${(test.instituteName || 'Coaching Institute').toUpperCase()}*`,
    `📊 *${test.title} — Rank List*`,
    `📅 ${dateStr}`,
    `━━━━━━━━━━━━━━━━━━`,
    `👥 Total Students: *${total}*`,
    `🏆 Highest Score: *${highest}/${maxScore}*`,
    `📈 Batch Average: *${avgScore}/${maxScore}*`,
    ``,
    `*Top 10 Rankers:*`,
  ];

  const top10 = ranked.slice(0, 10);
  if (top10.length === 0) {
    lines.push('No submissions yet.');
  } else {
    top10.forEach((s) => {
      const medal =
        s.rank === 1 ? '🥇' : s.rank === 2 ? '🥈' : s.rank === 3 ? '🥉' : `${s.rank}.`;
      lines.push(
        `${medal} *${s.studentName || 'Student'}* (${s.rollNumber || '—'}) — *${s.score}/${s.maxScore}* (${s.accuracy}%)`
      );
    });
  }

  lines.push('');
  lines.push('Congratulations to all students! Keep practicing. 💪');
  return lines.join('\n');
}

export function downloadFullCsv(
  test: TestDocument,
  ranked: RankedSubmission[]
): void {
  const subjects = getSubjectsFromTest(test);
  const headers = [
    'Rank',
    'Student Name',
    'Roll Number',
    'Batch Name',
    ...subjects.map((sub) => `${sub} Score`),
    'Total Score',
    'Max Score',
    'Correct',
    'Wrong',
    'Skipped',
    'Accuracy %',
    'Time Taken (sec)',
    'Tab Switches',
    'Submitted At',
  ];

  const escapeCsv = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = ranked.map((s) => [
    s.rank,
    s.studentName || 'Student',
    s.rollNumber || '—',
    s.batchName || 'General',
    ...subjects.map((sub) => getSubjectScore(s, sub)),
    s.score,
    s.maxScore,
    s.correctCount,
    s.wrongCount,
    s.skippedCount,
    s.accuracy,
    s.timeTakenSeconds,
    s.tabSwitchCount || 0,
    new Date(s.submittedAt).toISOString(),
  ]);

  const csvContent = [
    headers.map(escapeCsv).join(','),
    ...rows.map((r) => r.map(escapeCsv).join(',')),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeFileName = (test.title || 'results')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  link.href = url;
  link.download = `${safeFileName}-full-results.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
