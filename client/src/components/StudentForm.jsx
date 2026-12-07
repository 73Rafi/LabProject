import { useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { useLang, todayDhaka } from '../lib/i18n.jsx';
import { api } from '../lib/api.js';
import { Modal, Field, Input, Select, Textarea, Button, Notice, useToast } from './ui.jsx';

const EMPTY = {
  section_id: '',
  name: '',
  name_bn: '',
  gender: 'male',
  dob: '',
  blood_group: '',
  religion: 'Islam',
  guardian_name: '',
  guardian_relation: 'Father',
  guardian_phone: '',
  address: '',
  admission_date: '',
  discount_pct: 0,
  discount_reason: '',
  roll: '',
  charge_admission_fee: true,
};

/** Admission (new) or profile edit (student given). */
export default function StudentForm({ open, onClose, student, onSaved }) {
  const { meta, user } = useAuth();
  const { L, money } = useLang();
  const toast = useToast();
  const [form, setForm] = useState(() => (student ? { ...EMPTY, ...student, roll: student.roll } : { ...EMPTY, admission_date: todayDhaka() }));
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const section = meta.sections.find((s) => String(s.id) === String(form.section_id));
  const cls = section && meta.classes.find((c) => c.id === section.class_id);
  const isHead = user.role === 'headteacher';

  const submit = async (confirmDuplicate = false) => {
    setBusy(true);
    try {
      const body = { ...form, confirm_duplicate: confirmDuplicate };
      if (!isHead) {
        delete body.discount_pct;
        delete body.discount_reason;
      }
      const out = student ? await api(`/students/${student.id}`, { method: 'PUT', body }) : await api('/students', { method: 'POST', body });
      toast(
        'success',
        student
          ? L('Student updated.', 'তথ্য হালনাগাদ হয়েছে।')
          : L(`Admitted: ${out.student_code}, roll ${out.roll}.`, `ভর্তি সম্পন্ন: ${out.student_code}, রোল ${out.roll}।`),
      );
      onSaved?.(out);
      onClose();
    } catch (err) {
      if (err.status === 409 && err.details?.duplicate) setDuplicate(err.message);
      else toast('error', err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={student ? L('Edit student', 'শিক্ষার্থীর তথ্য সম্পাদনা') : L('New admission', 'নতুন ভর্তি')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {L('Cancel', 'বাতিল')}
          </Button>
          <Button onClick={() => submit(false)} loading={busy}>
            {student ? L('Save changes', 'সংরক্ষণ') : L('Admit student', 'ভর্তি করুন')}
          </Button>
        </>
      }
    >
      {duplicate && (
        <Notice tone="warn" className="mb-4">
          {duplicate}{' '}
          <button type="button" className="font-semibold underline" onClick={() => submit(true)}>
            {L('Admit anyway', 'তবুও ভর্তি করুন')}
          </button>
        </Notice>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={L('Class & section', 'শ্রেণি ও শাখা')} required>
          <Select value={form.section_id} onChange={set('section_id')}>
            <option value="">{L('Choose…', 'বাছাই করুন…')}</option>
            {meta.sections.map((s) => (
              <option key={s.id} value={s.id} disabled={!student && s.students >= s.capacity}>
                {s.class_name} – {s.name} ({s.students}/{s.capacity})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={L('Roll (leave blank for next free roll)', 'রোল (খালি রাখলে পরবর্তী রোল)')}>
          <Input type="number" min="1" value={form.roll} onChange={set('roll')} />
        </Field>
        <Field label={L('Name (English)', 'নাম (ইংরেজি)')} required>
          <Input value={form.name} onChange={set('name')} />
        </Field>
        <Field label={L('Name (Bangla)', 'নাম (বাংলা)')}>
          <Input value={form.name_bn ?? ''} onChange={set('name_bn')} />
        </Field>
        <Field label={L('Gender', 'লিঙ্গ')} required>
          <Select value={form.gender} onChange={set('gender')}>
            <option value="male">{L('Male', 'ছেলে')}</option>
            <option value="female">{L('Female', 'মেয়ে')}</option>
            <option value="other">{L('Other', 'অন্যান্য')}</option>
          </Select>
        </Field>
        <Field label={L('Date of birth', 'জন্ম তারিখ')}>
          <Input type="date" value={form.dob ?? ''} onChange={set('dob')} max={todayDhaka()} />
        </Field>
        <Field label={L('Blood group', 'রক্তের গ্রুপ')}>
          <Select value={form.blood_group ?? ''} onChange={set('blood_group')}>
            <option value="">—</option>
            {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((b) => (
              <option key={b}>{b}</option>
            ))}
          </Select>
        </Field>
        <Field label={L('Religion', 'ধর্ম')}>
          <Select value={form.religion ?? ''} onChange={set('religion')}>
            {['Islam', 'Hinduism', 'Buddhism', 'Christianity', 'Other'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        </Field>
        <Field label={L('Guardian name', 'অভিভাবকের নাম')} required>
          <Input value={form.guardian_name} onChange={set('guardian_name')} />
        </Field>
        <Field label={L('Relation', 'সম্পর্ক')}>
          <Select value={form.guardian_relation ?? ''} onChange={set('guardian_relation')}>
            {['Father', 'Mother', 'Brother', 'Sister', 'Uncle', 'Other'].map((r) => (
              <option key={r}>{r}</option>
            ))}
          </Select>
        </Field>
        <Field label={L('Guardian mobile (SMS alerts)', 'অভিভাবকের মোবাইল (এসএমএস)')} required hint="01XXXXXXXXX">
          <Input inputMode="tel" value={form.guardian_phone} onChange={set('guardian_phone')} placeholder="017XXXXXXXX" />
        </Field>
        {!student && (
          <Field label={L('Admission date', 'ভর্তির তারিখ')}>
            <Input type="date" value={form.admission_date} onChange={set('admission_date')} max={todayDhaka()} />
          </Field>
        )}
        <Field label={L('Address', 'ঠিকানা')} className="sm:col-span-2">
          <Textarea rows={2} value={form.address ?? ''} onChange={set('address')} />
        </Field>
        {isHead ? (
          <>
            <Field label={L('Tuition discount %', 'বেতন ছাড় %')} hint={L('Scholarship, sibling or staff child', 'বৃত্তি, ভাই-বোন বা স্টাফ সন্তান')}>
              <Input type="number" min="0" max="100" value={form.discount_pct} onChange={set('discount_pct')} />
            </Field>
            <Field label={L('Discount reason', 'ছাড়ের কারণ')}>
              <Input value={form.discount_reason ?? ''} onChange={set('discount_reason')} disabled={!Number(form.discount_pct)} />
            </Field>
          </>
        ) : (
          <p className="text-xs text-muted sm:col-span-2">{L('Fee discounts can only be approved by the head teacher.', 'ফি ছাড় শুধু প্রধান শিক্ষক অনুমোদন করতে পারেন।')}</p>
        )}
      </div>
      {!student && cls && (
        <label className="mt-4 flex items-start gap-3 rounded-lg border border-line bg-white p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 accent-navy" checked={form.charge_admission_fee} onChange={set('charge_admission_fee')} />
          <span>
            {L('Bill the admission fee', 'ভর্তি ফি বিল করুন')} <strong className="num">{money(cls.admission_fee)}</strong>
            <span className="block text-xs text-muted">
              {L(`Monthly tuition for ${cls.name}: `, `${cls.name} মাসিক বেতন: `)}
              {money(cls.monthly_fee)}
            </span>
          </span>
        </label>
      )}
    </Modal>
  );
}
