import { node, workflow } from "../../../src/core/n8n/index.js";

export default workflow(
  "Lead capture (demo)",
  `
  ## Lead capture
  Press **Execute workflow** to try it: no accounts, no keys, invented data.

  **To go live**, replace the nodes marked (mock):
  - *Save in CRM (mock)*: your CRM node (HubSpot, Pipedrive, GoHighLevel...). Search first, then create or update.
  - *AI score (mock)*: an AI node with the same three labels.
  - *Alert owner (mock)*: Slack, email or WhatsApp.
  `,
  [
    node.manual(),
    node.code("Demo leads", `
      return [
        { first_name: 'Laura', last_name: 'Gomez', email: 'laura@bluedoor.test', phone: '(305) 555-0101', message: 'We need a quote this week' },
        { first_name: 'Laura', last_name: 'Gomez', email: 'LAURA@bluedoor.test', phone: '305 555 0101', message: 'We need a quote this week' },
        { first_name: 'Diego', last_name: 'Paredes', email: 'diego@clinicanorte.test', phone: '+52 55 5555 0102', message: 'Busco más información' },
        { first_name: 'Bot', email: 'bot@spam.test', website_url: 'http://spam.test', message: 'Cheap clicks' },
        { first_name: 'Nobody', email: 'not-an-email', message: 'Hello' },
      ].map((json) => ({ json }));
    `),
    node.webhook("Web form", "lead-capture"),
    node.code("Clean and validate", `
      // Webhook nodes put the form inside "body"; the demo sends it directly.
      return $input.all().map(({ json }) => {
        const form = json.body ?? json;
        const text = (value) => String(value ?? '').replace(/\\s+/g, ' ').trim();
        const email = text(form.email).toLowerCase();
        const validEmail = /^[^\\s@,;<>]+@[^\\s@,;<>]+\\.[^\\s@.,;<>]+$/.test(email);
        let digits = text(form.phone).replace(/\\D/g, '');
        if (digits.length === 10) digits = '1' + digits; // default country: US
        const validPhone = digits.length >= 11 && digits.length <= 15;
        const spam = text(form.website_url) !== ''; // hidden field, only bots fill it in
        return { json: {
          valid: !spam && (validEmail || validPhone),
          problem: spam ? 'spam' : (validEmail || validPhone) ? null : 'no valid email or phone',
          firstName: text(form.first_name), lastName: text(form.last_name),
          email: validEmail ? email : null, phone: validPhone ? '+' + digits : null,
          message: text(form.message),
        } };
      });
    `),
    node.ifTrue("Is it a real lead?", "valid"),
    node.code("Save in CRM (mock)", `
      const team = ['Ana Torres', 'Ben Carter', 'Carla Ruiz'];
      const crm = $getWorkflowStaticData('global');
      crm.contacts = crm.contacts ?? [];
      crm.turn = crm.turn ?? 0;
      return $input.all().map(({ json: lead }) => {
        let contact = crm.contacts.find((c) => (lead.email && c.email === lead.email) || (lead.phone && c.phone === lead.phone));
        const isNew = !contact;
        if (!contact) {
          contact = { id: 'contact_' + (crm.contacts.length + 1), email: lead.email, phone: lead.phone, owner: team[crm.turn % team.length] };
          crm.turn += 1;
          crm.contacts.push(contact);
        }
        return { json: { ...lead, contactId: contact.id, owner: contact.owner, isNew } };
      });
    `),
    node.ifTrue("Is it new?", "isNew"),
    node.code("AI score (mock)", `
      const rules = {
        hot: ['this week', 'today', 'asap', 'quote', 'urgent', 'esta semana', 'hoy', 'urgente', 'cotización'],
        cold: ['just browsing', 'no rush', 'solo estoy viendo', 'sin prisa'],
      };
      return $input.all().map(({ json }) => {
        const message = json.message.toLowerCase();
        const found = (label) => rules[label].filter((word) => message.includes(word));
        const score = found('cold').length ? 'cold' : found('hot').length ? 'hot' : 'warm';
        const reason = score === 'warm' ? 'No clear signals' : 'Mentions: ' + found(score).join(', ');
        return { json: { ...json, score, reason, isHot: score === 'hot' } };
      });
    `),
    node.ifTrue("Is it hot?", "isHot"),
    node.code("Alert owner (mock)", `
      return $input.all().map(({ json }) => ({ json: {
        to: json.owner,
        alert: 'HOT lead: ' + json.firstName + ' ' + json.lastName + ' (' + (json.phone ?? json.email) + '): ' + json.message,
      } }));
    `),
  ],
  [
    ["Try it (demo data)", "Demo leads"],
    ["Demo leads", "Clean and validate"],
    ["Web form", "Clean and validate"],
    ["Clean and validate", "Is it a real lead?"],
    ["Is it a real lead?", "Save in CRM (mock)", 0],
    ["Save in CRM (mock)", "Is it new?"],
    ["Is it new?", "AI score (mock)", 0],
    ["AI score (mock)", "Is it hot?"],
    ["Is it hot?", "Alert owner (mock)", 0],
  ],
);
