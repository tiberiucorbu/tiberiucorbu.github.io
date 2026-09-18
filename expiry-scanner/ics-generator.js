/**
 * Generate RFC 5545 .ics calendar entries for expiry date reminders.
 */

function pad(n) { return String(n).padStart(2, '0'); }

function formatDate(d) {
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

/**
 * @param {Object} opts
 * @param {string} opts.summary        e.g. "ID Card Expires"
 * @param {string} [opts.description]  e.g. "Scanned on 2026-04-08"
 * @param {Date}   opts.expiryDate     the document date
 * @param {number} [opts.reminderDays=30]       how many days offset
 * @param {string} [opts.reminderDirection='before']  'before' = remind before date, 'after' = remind after date
 * @returns {string} ICS file content
 */
export function generateIcs({summary, description = '', expiryDate, reminderDays = 30, reminderDirection = 'before'}) {
    const uid = crypto.randomUUID();
    const now = new Date();
    const stamp = `${formatDate(now)}T${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}Z`;

    // Event is always on the expiry date; alarm fires before or after it
    const eventDate = expiryDate;

    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//TibiRocks//ExpiryScanner//EN',
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${formatDate(eventDate)}`,
        `DTEND;VALUE=DATE:${formatDate(eventDate)}`,
        `SUMMARY:${summary}`,
    ];

    if (description) lines.push(`DESCRIPTION:${description.replace(/\n/g, '\\n')}`);

    lines.push(
        'BEGIN:VALARM',
        `TRIGGER:${reminderDirection === 'after' ? `P${reminderDays}D` : (reminderDays > 0 ? `-P${reminderDays}D` : 'PT0S')}`,
        'ACTION:DISPLAY',
        `DESCRIPTION:${summary}`,
        'END:VALARM',
    );

    lines.push('END:VEVENT', 'END:VCALENDAR');
    return lines.join('\r\n');
}

/**
 * Trigger a .ics file download.
 * @param {string} icsContent
 * @param {string} [filename='reminder.ics']
 */
export function downloadIcs(icsContent, filename = 'reminder.ics') {
    const blob = new Blob([icsContent], {type: 'text/calendar;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}
