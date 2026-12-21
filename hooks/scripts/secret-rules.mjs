// GENERATED from packages/server/src/hooks/secret-rules.ts by vibelane. Do not edit.
// Pure module (Node built-ins only): it is also copied into hooks/ for the agent and git hooks.
// Our own rule set. Each pattern targets a well-known credential format.
export const SECRET_RULES = [
    {
        id: 'private-key',
        title: 'Private key',
        re: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/,
        severity: 'high',
    },
    {
        id: 'aws-access-key',
        title: 'AWS access key',
        re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/,
        severity: 'high',
    },
    {
        id: 'github-token',
        title: 'GitHub token',
        re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/,
        severity: 'high',
    },
    {
        id: 'anthropic-key',
        title: 'Anthropic API key',
        re: /\bsk-ant-[A-Za-z0-9_-]{30,}/,
        severity: 'high',
    },
    {
        id: 'openai-key',
        title: 'OpenAI API key',
        re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{40,}/,
        severity: 'high',
    },
    {
        id: 'stripe-live-key',
        title: 'Stripe live secret key',
        re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/,
        severity: 'high',
    },
    {
        id: 'google-api-key',
        title: 'Google API key',
        re: /\bAIza[0-9A-Za-z_-]{35}\b/,
        severity: 'medium',
    },
    {
        id: 'slack-token',
        title: 'Slack token',
        re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/,
        severity: 'high',
    },
    {
        id: 'telegram-bot-token',
        title: 'Telegram bot token',
        re: /\b[0-9]{8,10}:AA[A-Za-z0-9_-]{33}\b/,
        severity: 'high',
    },
    {
        id: 'database-url',
        title: 'Database URL with password',
        re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss):\/\/[^:\s/'"]+:[^@\s'"]{3,}@[^\s'"]+/,
        severity: 'high',
    },
    {
        id: 'jwt',
        title: 'JSON Web Token (may be a service key)',
        re: /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{20,}/,
        severity: 'medium',
    },
    {
        id: 'generic-secret',
        title: 'Hard-coded secret value',
        re: /\b(?:api[_-]?key|secret|token|passw(?:or)?d|private[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']([^"'\s]{16,})["']/i,
        severity: 'medium',
    },
];
const PLACEHOLDER = /(?:your|example|placeholder|changeme|dummy|sample|xxxx|<[^>]+>|\$\{|process\.env|import\.meta\.env|os\.environ|\*\*\*)/i;
function mask(value) {
    return value.length <= 8 ? '****' : `${value.slice(0, 4)}…${'*'.repeat(6)}`;
}
/** Scans one text for secrets. Values are never returned, only a masked preview. */
export function scanText(text, file) {
    const findings = [];
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
        if (line.length > 5000)
            return;
        let specific = false;
        for (const rule of SECRET_RULES) {
            if (rule.id === 'generic-secret' && specific)
                continue; // a named rule already explains this line
            const m = rule.re.exec(line);
            if (!m)
                continue;
            const value = m[1] ?? m[0];
            if (rule.id === 'generic-secret' && PLACEHOLDER.test(value))
                continue;
            if (rule.id === 'database-url' && PLACEHOLDER.test(m[0]))
                continue;
            if (rule.id !== 'generic-secret' && rule.id !== 'jwt')
                specific = true;
            findings.push({
                file,
                line: i + 1,
                rule: rule.id,
                title: rule.title,
                severity: rule.severity,
                preview: mask(value),
            });
        }
    });
    return findings;
}
