// Standard secondary-school structure used when DevLoop onboards a new school.
// Mirrors the NCTB curriculum: creative questions (CQ) + MCQ, practical for science,
// and an optional (4th) subject from Class 9.

const CORE = [
  { code: 'BAN', name: 'Bangla', name_bn: 'বাংলা', cq: 70, mcq: 30, prac: 0 },
  { code: 'ENG', name: 'English', name_bn: 'ইংরেজি', cq: 100, mcq: 0, prac: 0 },
  { code: 'MATH', name: 'Mathematics', name_bn: 'গণিত', cq: 70, mcq: 30, prac: 0 },
  { code: 'SCI', name: 'Science', name_bn: 'বিজ্ঞান', cq: 50, mcq: 25, prac: 25 },
  { code: 'BGS', name: 'Bangladesh & Global Studies', name_bn: 'বাংলাদেশ ও বিশ্বপরিচয়', cq: 70, mcq: 30, prac: 0 },
  { code: 'REL', name: 'Religion & Moral Education', name_bn: 'ধর্ম ও নৈতিক শিক্ষা', cq: 70, mcq: 30, prac: 0 },
  { code: 'ICT', name: 'ICT', name_bn: 'তথ্য ও যোগাযোগ প্রযুক্তি', cq: 0, mcq: 25, prac: 25 },
];
const OPTIONAL = { code: 'AGR', name: 'Agriculture Studies', name_bn: 'কৃষিশিক্ষা', cq: 50, mcq: 25, prac: 25, optional: true };

export const subjectsForGrade = (grade) => (grade >= 9 ? [...CORE, OPTIONAL] : CORE);

const CLASS_BN = { 6: 'ষষ্ঠ শ্রেণি', 7: 'সপ্তম শ্রেণি', 8: 'অষ্টম শ্রেণি', 9: 'নবম শ্রেণি', 10: 'দশম শ্রেণি' };

/**
 * Creates classes, sections and subjects for a school.
 * classes: [{ grade, sections: ['A','B'], monthly_fee, admission_fee }]
 */
export function provisionStructure(db, schoolId, classes) {
  const created = [];
  for (const c of classes) {
    const { id: classId } = db.run(
      'INSERT INTO classes (school_id, name, name_bn, grade, monthly_fee, admission_fee) VALUES (?, ?, ?, ?, ?, ?)',
      schoolId,
      `Class ${c.grade}`,
      CLASS_BN[c.grade] ?? null,
      c.grade,
      c.monthly_fee,
      c.admission_fee,
    );
    const sectionIds = c.sections.map(
      (name) =>
        db.run('INSERT INTO sections (school_id, class_id, name, capacity) VALUES (?, ?, ?, ?)', schoolId, classId, name, c.capacity ?? 40).id,
    );
    subjectsForGrade(c.grade).forEach((s, i) =>
      db.run(
        `INSERT INTO subjects (school_id, class_id, code, name, name_bn, cq_full, mcq_full, prac_full, is_optional, sort)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        schoolId,
        classId,
        s.code,
        s.name,
        s.name_bn,
        s.cq,
        s.mcq,
        s.prac,
        s.optional ? 1 : 0,
        i + 1,
      ),
    );
    created.push({ classId, grade: c.grade, sectionIds });
  }
  return created;
}

export const DEFAULT_CLASSES = [6, 7, 8, 9, 10].map((grade) => ({
  grade,
  sections: ['A'],
  monthly_fee: 600 + (grade - 6) * 100,
  admission_fee: 2000,
}));
