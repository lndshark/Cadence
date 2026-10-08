export const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(amount || 0);
};

export const formatDate = (dateString?: string): string => {
  if (!dateString) return 'N/A';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(dateString));
  } catch {
    return dateString;
  }
};

export const formatDateTime = (dateString?: string): string => {
  if (!dateString) return 'N/A';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(dateString));
  } catch {
    return dateString;
  }
};

export const formatPhoneNumber = (phone?: string): string => {
  if (!phone) return 'N/A';
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) {
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return phone;
};

export const exportCSV = (
  filename: string,
  headers: string[],
  data: (string | number)[][],
  summary?: Array<{ label: string; value: string }>
) => {
  let csvContent = '';
  if (summary && summary.length > 0) {
    summary.forEach(s => {
      csvContent += `"${s.label}","${String(s.value).replace(/"/g, '""')}"\n`;
    });
    csvContent += '\n';
  }

  csvContent += [
    headers.map(h => `"${h.replace(/"/g, '""')}"`).join(','),
    ...data.map(row =>
      row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')
    ),
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const exportPDF = (
  title: string,
  headers: string[],
  data: (string | number)[][],
  summary?: Array<{ label: string; value: string }>
) => {
  const printWindow = window.open('', '', 'height=750,width=950');
  if (!printWindow) {
    console.warn('Popup blocked');
    return;
  }

  const summaryHtml = summary
    ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:20px 0;">
        ${summary
          .map(
            s => `<div style="background:#f8fafc;padding:12px 16px;border:1px solid #cbd5e1;border-radius:8px;">
              <div style="font-size:12px;color:#64748b;margin-bottom:4px;">${s.label}</div>
              <div style="font-size:18px;font-weight:700;color:#0f172a;">${s.value}</div>
            </div>`
          )
          .join('')}
       </div>`
    : '';

  const rowsHtml = data
    .map(
      row =>
        `<tr style="border-bottom:1px solid #e2e8f0;">
          ${row.map(cell => `<td style="padding:10px 12px;font-size:13px;color:#334155;">${cell}</td>`).join('')}
        </tr>`
    )
    .join('');

  printWindow.document.write(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>${title}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; padding: 24px; color: #1e293b; }
          h1 { font-size: 24px; margin-bottom: 4px; color: #0f172a; }
          .meta { font-size: 13px; color: #64748b; margin-bottom: 16px; }
          table { width: 100%; border-collapse: collapse; margin-top: 16px; text-align: left; }
          th { background: #f1f5f9; padding: 10px 12px; font-size: 12px; font-weight: 600; text-transform: uppercase; color: #475569; border-bottom: 2px solid #cbd5e1; }
          tr:nth-child(even) { background-color: #fafafa; }
          @media print {
            body { padding: 0; }
          }
        </style>
      </head>
      <body>
        <h1>${title}</h1>
        <div class="meta">Generated: ${new Date().toLocaleString()}</div>
        ${summaryHtml}
        <table>
          <thead>
            <tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </body>
    </html>
  `);

  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
    printWindow.close();
  }, 300);
};
