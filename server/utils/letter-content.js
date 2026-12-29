/* ==========================================================================
   What an appointment letter says, position by position.

   The office picks a position from the dropdown. Each one has its own opening
   and its own list of duties; the RULES are the same for everybody.

   To add a position, add a row. `kind` must be one of LETTER_KINDS in
   routes/admin.js. The subject line is what is saved with an issued letter, so
   renaming a `role` that has been used makes old letters print the general
   duties instead of their own. Add a new row rather than renaming.

   Keep each duty under about 170 characters: the first page has room for six
   duties of two lines.
   ========================================================================== */
'use strict';

const ORG = require('../config').org.name;

const POSITIONS = [
  { key: 'trustee', role: 'Trustee', kind: 'board',
    opening: `In recognition of your experience and your commitment to public service, we are pleased to appoint you as a Trustee of ${ORG}.`,
    duties: ['Guide the Foundation so that its work always serves its charitable objects and its trust deed.',
      'Attend trustee meetings, and take part in decisions with care and in good faith.',
      'Review the accounts, budgets and yearly reports, and ask for clarification wherever it is needed.',
      'Declare any personal interest in a matter before it is discussed, and stay out of that decision.',
      'Protect the property, funds and good name of the Foundation.'] },
  { key: 'boardmember', role: 'Board Member', kind: 'board',
    opening: `We value your knowledge and your support for our work, and are pleased to appoint you as a Board Member of ${ORG}.`,
    duties: ['Attend board meetings and give independent, honest advice.',
      'Help plan new programmes and review the progress of those already running.',
      'Support the trustees in keeping the work open, lawful and well recorded.',
      'Represent the Foundation at public events when the board asks you to.',
      'Declare any personal interest before a matter is discussed.'] },
  { key: 'president', role: 'President', kind: 'board',
    opening: `With confidence in your leadership, we are pleased to appoint you as President of ${ORG}.`,
    duties: ['Lead the Foundation and chair its meetings.',
      'See that decisions of the board are carried out on time.',
      'Represent the Foundation before government offices, partners and the public.',
      'Guide office bearers and volunteers, and settle differences fairly.',
      'Review the work and the accounts regularly with the Secretary and the Treasurer.'] },
  { key: 'secretary', role: 'Secretary', kind: 'board',
    opening: `With trust in your ability to organise and to lead, we are pleased to appoint you as Secretary of ${ORG}.`,
    duties: ['Run the daily office work of the Foundation and its correspondence.',
      'Call meetings, prepare the agenda and keep the minutes.',
      'Keep the registers of members, volunteers, letters and certificates correct and up to date.',
      'See that registrations, returns and reports are filed on time.',
      'Coordinate between the board, the programme teams and the volunteers.'] },
  { key: 'treasurer', role: 'Treasurer', kind: 'board',
    opening: `With trust in your honesty and care, we are pleased to appoint you as Treasurer of ${ORG}.`,
    duties: ['Keep true and complete accounts of the money received and spent by the Foundation.',
      'Match donations received through the website with the bank account and the receipts issued.',
      'Check that every expense is approved, is for the work of the Foundation and has a bill.',
      'Present the accounts to the board, and help the auditor with every record asked for.',
      'Report any difference or doubt in the accounts to the board at once.'] },
  { key: 'districtcoord', role: 'District Coordinator', kind: 'staff',
    opening: `We are pleased to appoint you as District Coordinator of ${ORG}, to lead our work in your district.`,
    duties: ['Plan and look after the Foundation’s activities across the district, with the approval of the office.',
      'Build and guide a team of volunteers in the blocks and villages.',
      'Keep contact with schools, health centres, panchayats and local offices for our programmes.',
      'Identify the people who most need help, and share correct details with the office.',
      'Send a monthly report of work done, with photographs and attendance.'] },
  { key: 'coordinator', role: 'Programme Coordinator', kind: 'staff',
    opening: `We are pleased to appoint you as Programme Coordinator of ${ORG}, to plan and carry out our programmes.`,
    duties: ['Plan each programme with its dates, place, people and approved budget.',
      'Coordinate volunteers, trainers and local partners so that activities run on time.',
      'See that every activity is safe, respectful and open to all without discrimination.',
      'Keep attendance, photographs and expense records, and hand them to the office.',
      'Send a short report after each programme, with results and suggestions.'] },
  { key: 'staff', role: 'Staff Member', kind: 'staff',
    opening: `We are pleased to appoint you as a Staff Member of ${ORG}, to support the daily work of the Foundation.`,
    duties: ['Carry out the office and programme work given to you by the person you report to.',
      'Keep files, registers and online records correct and up to date.',
      'Attend to visitors, members and donors politely, and guide them correctly.',
      'Take care of the equipment and documents placed in your charge.',
      'Inform the office in advance when you cannot attend.'] },
  { key: 'trainer', role: 'Trainer', kind: 'staff',
    opening: `We value your skill and your wish to teach, and are pleased to appoint you as a Trainer at ${ORG}.`,
    duties: ['Prepare and take classes according to the training plan agreed with the office.',
      'Teach every learner with patience and equal respect.',
      'Keep attendance and a record of each learner’s progress.',
      'Look after the training room, computers, tools and study material.',
      'Recommend for a certificate only those learners who have truly completed the course.'] },
  { key: 'volunteer', role: 'Volunteer', kind: 'volunteer',
    opening: `Thank you for offering your time to ${ORG}. We are pleased to appoint you as a Volunteer.`,
    duties: ['Take part in the Foundation’s activities at the times you have agreed to.',
      'Follow the guidance of the coordinator or office bearer in charge.',
      'Treat every person we serve with kindness, equality and respect.',
      'Carry your ID card at every activity, and use it only for the Foundation’s work.',
      'Tell the coordinator early if you cannot attend.'] },
  { key: 'fieldvol', role: 'Field Volunteer', kind: 'volunteer',
    opening: `Thank you for choosing to serve in the field. We are pleased to appoint you as a Field Volunteer of ${ORG}.`,
    duties: ['Visit the villages and communities given to you, and explain our programmes correctly.',
      'Help families find out which programmes can help them, without making any promise of money or benefit.',
      'Collect survey and beneficiary details truthfully, with the person’s consent, and keep them private.',
      'Support health camps, tree planting, digital classes and other field activities.',
      'Report each visit to the coordinator, and put your own safety and the community’s safety first.'] },
  { key: 'eventvol', role: 'Event Volunteer', kind: 'volunteer',
    opening: `Thank you for offering your time to our events. We are pleased to appoint you as an Event Volunteer of ${ORG}.`,
    duties: ['Help prepare the venue, material and registration desk before the event.',
      'Welcome guests and participants, and guide them politely.',
      'Help keep the crowd, children and elderly visitors safe, and report any emergency at once.',
      'Stay at the duty given to you until the event is over and the place is clean.',
      'Take photographs only with permission, and share them with the office.'] },
  { key: 'intern', role: 'Intern', kind: 'intern',
    opening: `We are pleased to offer you a place as an Intern at ${ORG}. We hope it gives you useful experience of social work.`,
    duties: ['Complete the work and learning tasks given by your guide, on time.',
      'Keep a simple record of your daily work, and submit a report at the end.',
      'Keep regular attendance, and inform your guide in advance of any leave.',
      'Use the Foundation’s documents, photographs and data only for your internship work.',
      'A certificate is given after the internship is completed satisfactorily.'] },
  { key: 'advisor', role: 'Advisor', kind: 'advisor',
    opening: `We respect your knowledge and experience, and are pleased to appoint you as an Advisor to ${ORG}.`,
    duties: ['Give independent advice in your field of experience when the Foundation asks for it.',
      'Review plans and reports shared with you, and suggest improvements.',
      'Help the Foundation connect with experts and institutions that can support its work.',
      'Tell us of any interest of your own that may affect your advice.',
      'The position is advisory: final decisions rest with the trustees.'] },
  { key: 'other', role: null, kind: 'other',
    opening: null,      // written from the typed position, see contentFor
    duties: ['Carry out the work of this position sincerely, as guided by the person you report to.',
      'Work with the team, and treat every person we serve with equality and respect.',
      'Keep correct records of your work and share them with the office.',
      'Take care of any equipment, documents or ID card given to you.',
      'Inform the office early if you cannot attend to your duty.'] }
];

/* The same for every position, printed on page 2. `site` is the Foundation's
   web address. NOT reviewed by a lawyer. The first rule says "honorary" as the
   Foundation's own decision; it deliberately does not claim that a government
   rule forbids pay, because we know of none that says so for every position. */
const RULES = site => [
  ['No salary', 'This is an honorary position in a charitable trust. No salary, wage, commission or other payment will be made to you for it, now or later. This letter is not an offer of paid employment.'],
  ['No collection of money', `You have no authority to ask for, collect or accept money or any other financial support from anyone in the name of the Foundation. Every donation must be made by the donor directly through the official website, ${site}, which issues the receipt.`],
  ['No unlawful work', 'You will not take part in any unlawful activity, or use the Foundation’s name, logo, letter or ID card for personal gain. You will be personally answerable for any such act.'],
  ['Complaints', 'Any complaint against you will be looked into by the Foundation. If it is found to be true, your appointment and your membership will be cancelled, and further action may be taken under the Foundation’s rules and the law.'],
  ['Issued online', `This letter is issued online. It is valid only while its reference is shown as valid at ${site}/verify.`],
  ['True information', 'The appointment depends on the documents and information you have given being correct. If they are false, it is void from the start.'],
  ['Privacy', 'You will keep private all information about the Foundation, its donors and the people it serves, during and after your service, unless the law requires you to share it.'],
  ['Conduct', 'You will follow the Foundation’s code of conduct and its policies on protecting children and vulnerable adults and on preventing sexual harassment.']
];

function contentFor(subject, role) {
  const p = POSITIONS.find(x => x.role && 'Appointment as ' + x.role === subject) || POSITIONS.find(x => x.key === 'other');
  return { ...p, opening: p.opening || `We are pleased to appoint you as ${role} at ${ORG}.` };
}

module.exports = { POSITIONS, RULES, contentFor };
