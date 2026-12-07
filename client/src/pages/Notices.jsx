import { useEffect, useState } from 'react';
import { Megaphone, Plus, Trash2, MessageSquare } from 'lucide-react';
import { useApi, api, qs } from '../lib/api.js';
import { useAuth, isManager } from '../lib/auth.jsx';
import { useLang, currentPeriod } from '../lib/i18n.jsx';
import { Card, PageHeader, Button, Badge, Loading, ErrorBox, Empty, Tabs, Modal, Field, Input, Textarea, Select, Table, Th, Td, Stat, Notice, useAction } from '../components/ui.jsx';

function NewNotice({ open, onClose, onDone }) {
  const { meta } = useAuth();
  const { L, money, num, nm } = useLang();
  const [form, setForm] = useState({ title: '', body: '', audience: 'all', class_id: '', send_sms: false });
  const [estimate, setEstimate] = useState(null);
  const [run, busy] = useAction();
  const smsAllowed = ['all', 'parents'].includes(form.audience);

  useEffect(() => {
    if (!form.send_sms || !smsAllowed) return setEstimate(null);
    const t = setTimeout(() => {
      api('/notices/estimate', { method: 'POST', body: form }).then(setEstimate).catch(() => setEstimate(null));
    }, 400);
    return () => clearTimeout(t);
  }, [form, smsAllowed]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={L('New notice', 'নতুন নোটিশ')}
      footer={
        <Button
          icon={Megaphone}
          loading={busy}
          disabled={!form.title || !form.body}
          onClick={async () => {
            const out = await run(
              () => api('/notices', { method: 'POST', body: { ...form, send_sms: form.send_sms && smsAllowed } }),
              (o) => (o.sms_count ? L(`Notice posted and ${o.sms_count} SMS sent.`, `নোটিশ প্রকাশিত এবং ${o.sms_count}টি এসএমএস পাঠানো হয়েছে।`) : L('Notice posted.', 'নোটিশ প্রকাশিত।')),
            );
            if (out) {
              onDone();
              onClose();
            }
          }}
        >
          {L('Post notice', 'প্রকাশ করুন')}
        </Button>
      }
    >
      <div className="space-y-3">
        <Field label={L('Title', 'শিরোনাম')}>
          <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </Field>
        <Field label={L('Message', 'বার্তা')}>
          <Textarea rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={L('Audience', 'প্রাপক')}>
            <Select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
              <option value="all">{L('Everyone', 'সবাই')}</option>
              <option value="parents">{L('Parents', 'অভিভাবক')}</option>
              <option value="students">{L('Students', 'শিক্ষার্থী')}</option>
              <option value="teachers">{L('Teachers', 'শিক্ষক')}</option>
            </Select>
          </Field>
          <Field label={L('Class', 'শ্রেণি')}>
            <Select value={form.class_id} onChange={(e) => setForm({ ...form, class_id: e.target.value })}>
              <option value="">{L('Whole school', 'পুরো স্কুল')}</option>
              {meta.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {nm(c)}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {smsAllowed && (
          <label className="flex items-start gap-3 rounded-lg border border-line bg-white p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 accent-navy" checked={form.send_sms} onChange={(e) => setForm({ ...form, send_sms: e.target.checked })} />
            <span>
              {L('Also send as SMS to guardians', 'অভিভাবকদের এসএমএস হিসেবেও পাঠান')}
              {estimate && (
                <span className="block text-xs text-muted">
                  {num(estimate.recipients)} {L('numbers', 'নম্বর')} × {num(estimate.segments)} {L('part(s)', 'অংশ')} ≈ {money(estimate.cost)}
                </span>
              )}
            </span>
          </label>
        )}
      </div>
    </Modal>
  );
}

function SmsLog() {
  const { L, money, num, dateTime } = useLang();
  const [month, setMonth] = useState(currentPeriod());
  const { data, error } = useApi(`/sms${qs({ month })}`);
  const catLabel = {
    absence: L('Absence alert', 'অনুপস্থিতি'),
    result: L('Result', 'ফলাফল'),
    payment: L('Payment receipt', 'পেমেন্ট'),
    due_reminder: L('Due reminder', 'বকেয়া রিমাইন্ডার'),
    notice: L('Notice', 'নোটিশ'),
  };
  if (error) return <ErrorBox error={error} />;
  if (!data) return <Loading />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Input type="month" value={month} max={currentPeriod()} onChange={(e) => setMonth(e.target.value)} className="w-48" />
        <span className="text-xs text-muted">
          {L('Gateway rate', 'গেটওয়ে রেট')} {money(data.rate_per_segment)} / {L('part', 'অংশ')}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={L('Messages', 'বার্তা')} value={num(data.totals.count)} icon={MessageSquare} />
        <Stat label={L('SMS parts', 'এসএমএস অংশ')} value={num(data.totals.segments)} sub={L('Bangla: 70 characters per part', 'বাংলা: প্রতি অংশে ৭০ অক্ষর')} />
        <Stat label={L('Cost', 'খরচ')} value={money(data.totals.cost)} tone="accent" />
        <Stat label={L('Failed', 'ব্যর্থ')} value={num(data.totals.failed ?? 0)} sub={L('invalid numbers', 'ভুল নম্বর')} tone="bad" />
      </div>
      <Card title={L('Outbox', 'আউটবক্স')} subtitle={data.by_category.map((c) => `${catLabel[c.category] ?? c.category}: ${num(c.count)}`).join(' · ')}>
        {data.messages.length === 0 ? (
          <Empty title={L('No SMS this month', 'এ মাসে কোনো এসএমএস নেই')} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{L('Time', 'সময়')}</Th>
                <Th>{L('To', 'প্রাপক')}</Th>
                <Th>{L('Type', 'ধরন')}</Th>
                <Th>{L('Message', 'বার্তা')}</Th>
                <Th>{L('Status', 'অবস্থা')}</Th>
              </tr>
            </thead>
            <tbody>
              {data.messages.map((m) => (
                <tr key={m.id}>
                  <Td className="text-xs whitespace-nowrap text-muted">{dateTime(m.created_at)}</Td>
                  <Td className="num text-xs whitespace-nowrap">
                    {m.to_phone}
                    {m.student_name && <span className="block text-muted">{m.student_name}</span>}
                  </Td>
                  <Td>
                    <Badge tone="brand">{catLabel[m.category] ?? m.category}</Badge>
                  </Td>
                  <Td className="max-w-md text-xs leading-relaxed whitespace-normal">{m.message}</Td>
                  <Td>
                    <Badge tone={m.status === 'sent' ? 'ok' : m.status === 'failed' ? 'bad' : 'warn'}>{m.status}</Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}

export default function Notices() {
  const { user } = useAuth();
  const { L, date } = useLang();
  const manager = isManager(user);
  const [tab, setTab] = useState('notices');
  const [create, setCreate] = useState(false);
  const { data, error, reload } = useApi('/notices');
  const [run] = useAction();
  const audience = { all: L('Everyone', 'সবাই'), parents: L('Parents', 'অভিভাবক'), students: L('Students', 'শিক্ষার্থী'), teachers: L('Teachers', 'শিক্ষক') };

  return (
    <>
      <PageHeader
        eyebrow={L('Parent communication', 'অভিভাবক যোগাযোগ')}
        title={manager ? L('Notices & SMS', 'নোটিশ ও এসএমএস') : L('Notices', 'নোটিশ')}
        actions={
          manager && (
            <Button icon={Plus} variant="accent" onClick={() => setCreate(true)}>
              {L('New notice', 'নতুন নোটিশ')}
            </Button>
          )
        }
      />
      {manager && (
        <Tabs
          tabs={[
            { id: 'notices', label: L('Notice board', 'নোটিশ বোর্ড') },
            { id: 'sms', label: L('SMS log & cost', 'এসএমএস লগ ও খরচ') },
          ]}
          value={tab}
          onChange={setTab}
        />
      )}
      {tab === 'sms' && manager ? (
        <SmsLog />
      ) : (
        <>
          <ErrorBox error={error} />
          {!data ? (
            <Loading />
          ) : data.length === 0 ? (
            <Empty icon={Megaphone} title={L('No notices', 'কোনো নোটিশ নেই')} />
          ) : (
            <div className="space-y-3">
              {data.map((n) => (
                <Card key={n.id}>
                  <div className="flex items-start gap-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-deep">
                      <Megaphone className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-navy">{n.title}</h3>
                        <Badge>{audience[n.audience]}</Badge>
                        {n.class_name && <Badge tone="brand">{n.class_name}</Badge>}
                        {n.sms_count > 0 && (
                          <Badge tone="ok">
                            <MessageSquare className="size-3" /> {n.sms_count} SMS
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1.5 text-sm whitespace-pre-line text-ink">{n.body}</p>
                      <p className="mt-2 text-xs text-muted">
                        {date(n.created_at)} · {n.created_by_name}
                      </p>
                    </div>
                    {manager && (
                      <Button
                        size="sm"
                        variant="dangerGhost"
                        icon={Trash2}
                        aria-label={L('Delete', 'মুছুন')}
                        onClick={() => window.confirm(L('Delete this notice?', 'নোটিশটি মুছবেন?')) && run(() => api(`/notices/${n.id}`, { method: 'DELETE' })).then(reload)}
                      />
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
      {!manager && <Notice className="mt-5">{L('Important notices also reach guardians by SMS.', 'গুরুত্বপূর্ণ নোটিশ অভিভাবকের মোবাইলে এসএমএসেও যায়।')}</Notice>}
      {create && <NewNotice open onClose={() => setCreate(false)} onDone={reload} />}
    </>
  );
}
