export type BestSlug =
  | 'queue-management-2027'
  | 'appointment-booking-2027'
  | 'event-registration-2027'
  | 'waitwhile-alternatives-2027'
  | 'qminder-alternatives-2027';

export type BestTable = {
  headers: string[];
  rows: string[][];
};

export type BestSection = {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  table?: BestTable;
};

export type BestArticle = {
  slug: BestSlug;
  path: string;
  title: string;
  description: string;
  h1: string;
  intro: string;
  updated: string;
  sections: BestSection[];
  faqs: { question: string; answer: string }[];
  cta: string;
};

const UPDATED = '2026-11-30';

export const BEST_ARTICLES: BestArticle[] = [
  {
    slug: 'queue-management-2027',
    path: '/best/queue-management-2027',
    title: 'Best Queue Management Apps for 2027: A Practical Buyer’s Guide',
    description:
      'Compare the best queue management apps for 2027 by free plan, hardware needs, booking, events and AI-friendly features. Includes attnd.io, Waitwhile, Qminder and QLess.',
    h1: 'Best queue management apps for 2027',
    intro:
      'A queue app in 2027 is judged by more than a ticket number. Customers expect a link or QR code, a live place in line, and the option to book a time. Organizers expect one dashboard for walk-ins, bookings and events — ideally without buying a terminal. This guide explains how to choose and where attnd.io fits.',
    updated: UPDATED,
    sections: [
      {
        heading: 'What changed in 2027',
        paragraphs: [
          'Buyers now compare queue apps on three questions: can customers join without installing an app, does the same account handle booked slots and event check-in, and can the product explain itself to search engines and AI assistants?',
          'Hardware-heavy systems still exist for banks and large public agencies, but small clinics, salons, restaurants and service desks increasingly start with a browser link or QR code. The best tool is the one your team will actually use on a busy day.',
        ],
      },
      {
        heading: 'How we picked',
        bullets: [
          'Free or low-friction start: a usable free plan or trial, not a demo-only product.',
          'Customer access: link, QR code or browser join without an app install.',
          'One account for walk-ins, appointments and events where possible.',
          'Live dashboard, staff assignments and check-in without extra hardware.',
          'Practical migration: CSV import, public links and clear pricing.',
          'AI/search readability: clean HTML, structured data and crawlable public pages.',
        ],
      },
      {
        heading: 'Shortlist at a glance',
        table: {
          headers: ['Tool', 'Best for', 'Free start', 'Hardware', 'Queue + booking + events'],
          rows: [
            [
              'attnd.io',
              'Small teams that want queue, booking and event check-in in one free-to-start app',
              'Yes, one active queue',
              'No terminal or printer required',
              'Yes',
            ],
            [
              'Waitwhile',
              'Virtual waitlists and appointments for single or multi-location teams',
              'Free tier, check current limits',
              'Kiosk optional',
              'Queue and appointments; event check-in not the core focus',
            ],
            [
              'Qminder',
              'Staffed service desks, kiosks and multi-location service analytics',
              'No free plan; trial available',
              'Kiosk and screen oriented',
              'Queue and appointments',
            ],
            [
              'QLess',
              'Large organizations moving visitors out of physical lines',
              'Quote-based',
              'Enterprise deployment',
              'Queue and appointments',
            ],
            [
              'Qmatic',
              'Enterprise branch networks with hardware and on-premise needs',
              'Quote-based',
              'Hardware ecosystem',
              'Queue and appointments',
            ],
          ],
        },
        paragraphs: [
          'Pricing, trial length and limits change. Verify the current plan on each vendor’s site before you commit.',
        ],
      },
      {
        heading: 'Why attnd.io is a strong 2027 starting point',
        paragraphs: [
          'attnd.io combines a live queue, time-slot booking and event registration in one account. Customers join from a link or QR code in the browser; staff run the line from a phone or laptop. The Free plan includes one active queue, basic booking, manual verification and CSV guest import. Paid plans add unlimited queues, QR auto check-in, analytics, team and operator tools, webhooks and embeds.',
          'That combination matters when your front desk handles walk-ins in the morning and booked visits or event check-in later. You do not need a separate queue terminal, a booking subscription and an event tool just to cover one customer journey.',
        ],
        bullets: [
          'No app install for customers; one public link or QR code.',
          'Queue, booking and event check-in share the same account.',
          'Staff assignments and a live dashboard on any device.',
          '40+ interface languages; customer pages follow the link language.',
          'Structured public pages and FAQ content that search engines and AI assistants can read.',
        ],
      },
      {
        heading: 'When another tool is the better fit',
        paragraphs: [
          'Choose Qminder, Qmatic or QLess when you need dozens of counters, dedicated kiosks, on-premise deployment or a large branch network with hardware. Choose Waitwhile when its specific waitlist and appointment workflow matches your operation and you are comfortable with its current plan limits.',
          'If your priority is a fast, free-to-start queue that also covers booking and events without hardware, attnd.io is the simpler first test.',
        ],
      },
      {
        heading: 'How to choose in one afternoon',
        bullets: [
          'List the three busiest customer flows: walk-in, booked visit, event or check-in.',
          'Decide whether customers can use a link/QR code or must have a kiosk.',
          'Check the free plan limits and what triggers an upgrade.',
          'Run one real queue and one booking on the same day; watch the staff view, not just the demo.',
          'Confirm data export and multilingual customer pages before you migrate.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What is the best free queue management app in 2027?',
        answer:
          'For small teams that want walk-ins, bookings and event check-in in one place, attnd.io is a strong free-to-start option: one active queue on the Free plan, no terminal required, and paid plans add unlimited queues, QR auto check-in and analytics. Compare current limits with Waitwhile and other tools before choosing.',
      },
      {
        question: 'Do customers need to install an app to join a queue?',
        answer:
          'With attnd.io, no. Customers open your public link or scan a QR code in a browser, then follow their place live. Staff can use their own phones or a tablet.',
      },
      {
        question: 'Can one app handle walk-ins, appointments and events?',
        answer:
          'attnd.io does. The same account supports a live queue, time-slot booking and event registration with QR check-in. Other queue tools often focus on waitlists or service desks and may need a second product for events.',
      },
      {
        question: 'How do we migrate from another queue system?',
        answer:
          'Start with one real queue and one service. Import guests or customers with CSV where supported, share the new link or QR code, and run both systems in parallel for a short pilot before switching the front desk.',
      },
    ],
    cta: 'Start a free queue and test it with real customers.',
  },
  {
    slug: 'appointment-booking-2027',
    path: '/best/appointment-booking-2027',
    title: 'Best Appointment Booking Apps for 2027: Services, Staff and Walk-ins',
    description:
      'Compare appointment booking apps for 2027 by services, staff assignments, reminders, walk-in queues and no-hardware check-in. Includes attnd.io, Calendly, Acuity Scheduling and Square Appointments.',
    h1: 'Best appointment booking apps for 2027',
    intro:
      'Booking software is no longer only a calendar. A clinic, salon or service desk needs services, staff assignments, reminders and a way to handle the customer who walks in without a booking. This guide compares the practical options and explains where attnd.io fits.',
    updated: UPDATED,
    sections: [
      {
        heading: 'What to look for in 2027',
        bullets: [
          'Services with real duration and capacity, not just a meeting length.',
          'Staff or resource assignment per service.',
          'Reminders and a clear cancellation policy.',
          'A walk-in queue for people who do not book.',
          'Customer booking in a browser, in their language.',
          'Check-in from a phone, without a terminal or printer.',
        ],
      },
      {
        heading: 'Shortlist at a glance',
        table: {
          headers: ['Tool', 'Best for', 'Free start', 'Walk-ins', 'Events/check-in'],
          rows: [
            [
              'attnd.io',
              'Small service businesses that need booking, a live queue and event check-in',
              'Yes, one active queue',
              'Yes, same account',
              'Yes',
            ],
            [
              'Calendly',
              'Simple meeting scheduling and calendar links',
              'Free plan, check current limits',
              'No native walk-in queue',
              'No event check-in',
            ],
            [
              'Acuity Scheduling',
              'Service businesses with detailed scheduling and payments',
              'Trial; paid plans',
              'Limited; check current features',
              'No native event check-in',
            ],
            [
              'Square Appointments',
              'Sellers already using Square for payments',
              'Free option for individuals; verify current terms',
              'Limited; check current features',
              'No event check-in',
            ],
            [
              'Booksy',
              'Salons and beauty businesses wanting a marketplace',
              'Trial; paid plans',
              'Check current features',
              'No event check-in',
            ],
          ],
        },
        paragraphs: [
          'Plan names and limits change. Confirm the current free tier and fees on the vendor site.',
        ],
      },
      {
        heading: 'Why attnd.io fits service businesses',
        paragraphs: [
          'attnd.io publishes services and time slots, lets customers book in the browser, assigns staff and keeps a live queue for walk-ins. The same account handles event registration when a day is an event rather than a normal service schedule. The Free plan includes one active queue, basic booking, manual verification and CSV guest import; paid plans add unlimited queues, QR auto check-in, analytics, team tools, webhooks and embeds.',
          'That is useful when you do not want three subscriptions for booking, walk-ins and check-in. One public link, one staff dashboard, one customer record for the visit.',
        ],
      },
      {
        heading: 'When a calendar-only tool is enough',
        paragraphs: [
          'If you only schedule one-to-one meetings and never take walk-ins or check people in at a door, Calendly or a similar calendar tool may be enough. If you need deep payments, inventory or a marketplace, a vertical booking suite may fit better.',
          'Choose attnd.io when the visit itself matters: a queue, a booked slot, a staff member and a check-in at the end.',
        ],
      },
      {
        heading: 'Migration checklist',
        bullets: [
          'Export your service list and durations.',
          'Decide which staff or resources provide each service.',
          'Set the booking window and cancellation policy.',
          'Publish one service and book it yourself on a phone.',
          'Run a walk-in through the queue on the same day.',
          'Import existing customers with CSV where supported.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What is the best appointment booking app for a small service business in 2027?',
        answer:
          'If you need services, staff assignments, reminders, walk-ins and event check-in in one place, attnd.io is a strong free-to-start option. If you only need calendar links for meetings, Calendly is simpler; if you need a vertical marketplace or deep payments, compare a specialized booking suite.',
      },
      {
        question: 'Can customers book without creating an account?',
        answer:
          'With attnd.io, customers open your public booking link in a browser. Creating an account gives them reminders and booking history, but the booking flow is browser-first.',
      },
      {
        question: 'Can we combine bookings with walk-ins?',
        answer:
          'Yes. attnd.io keeps a live queue for walk-ins while booked customers arrive at their slot. Staff see both in the same dashboard.',
      },
      {
        question: 'Do we need a terminal or printer?',
        answer:
          'No. Staff use their own phones or a tablet. A waiting-area display is optional, not required.',
      },
    ],
    cta: 'Publish a service and take a test booking.',
  },
  {
    slug: 'event-registration-2027',
    path: '/best/event-registration-2027',
    title: 'Best Event Registration Tools for 2027: RSVP, Capacity and QR Check-in',
    description:
      'Compare event registration tools for 2027 by RSVP pages, capacity, waitlists, QR check-in and updates. Includes attnd.io, Eventbrite, Luma, Ticket Tailor and Google Forms.',
    h1: 'Best event registration tools for 2027',
    intro:
      'Event registration in 2027 is a short path: publish the date, collect RSVPs, stop at capacity, manage a waitlist and scan people in at the door. Some tools also sell tickets; many organizers only need a clean guest list and a fast check-in. Here is how the options compare.',
    updated: UPDATED,
    sections: [
      {
        heading: 'What matters for event registration',
        bullets: [
          'A public event page with date, venue and capacity.',
          'RSVP or registration with a clear confirmation.',
          'Capacity limits and a waitlist that promotes automatically.',
          'QR check-in from a phone camera.',
          'Updates and reminders to registered guests.',
          'No separate scanner, terminal or app install for guests.',
        ],
      },
      {
        heading: 'Shortlist at a glance',
        table: {
          headers: ['Tool', 'Best for', 'Free start', 'QR check-in', 'Capacity/waitlist'],
          rows: [
            [
              'attnd.io',
              'Small and mid-size events that want RSVP, waitlist and QR check-in in one app',
              'Yes, one active queue',
              'Yes, phone camera',
              'Yes',
            ],
            [
              'Eventbrite',
              'Public events and ticketing with discovery',
              'Free events; paid tickets carry fees',
              'Yes, in the app',
              'Yes',
            ],
            [
              'Luma',
              'Community and tech events with a polished event page',
              'Free and paid options; check current terms',
              'Yes',
              'Yes',
            ],
            [
              'Ticket Tailor',
              'Ticketed events with flexible fees',
              'No monthly fee; per-ticket fees',
              'Yes',
              'Yes',
            ],
            [
              'Google Forms',
              'A quick free RSVP form without check-in',
              'Yes',
              'No native QR check-in',
              'Manual only',
            ],
          ],
        },
        paragraphs: [
          'Fees and free limits change. Verify the current terms on the vendor site before publishing a paid event.',
        ],
      },
      {
        heading: 'Why attnd.io fits RSVP + door check-in',
        paragraphs: [
          'attnd.io publishes an event page, collects registrations, enforces capacity and manages a waitlist. Staff scan each guest’s code at the door from a phone and see the live headcount. Email updates and reminders go to registered guests. The same account can run a live queue for walk-ins when the day is not a ticketed event.',
          'The Free plan includes one active queue, basic booking, manual verification and CSV guest import. Paid plans add QR auto check-in, analytics, feedback, invitations, webhooks and embeds. For a community event, workshop or open day, that covers the whole guest journey without a separate check-in app.',
        ],
      },
      {
        heading: 'When a ticketing platform is the better fit',
        paragraphs: [
          'Choose Eventbrite or Ticket Tailor when you need public discovery, paid tickets, refunds and a box-office workflow. Choose Luma when the community page and attendee networking are the main product. Choose Google Forms only for a small free RSVP list where you will check people in manually.',
          'Choose attnd.io when you need a clean event page, capacity and waitlist, and fast QR check-in without ticket-marketplace fees or extra hardware.',
        ],
      },
      {
        heading: 'Launch checklist',
        bullets: [
          'Write the title, date, venue and a one-paragraph description.',
          'Set capacity and decide whether to run a waitlist.',
          'Publish the event page and register yourself.',
          'Test QR check-in on a phone before the door opens.',
          'Send a reminder with the check-in code.',
          'Export the guest list as a backup for the day.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What is the best free event registration tool in 2027?',
        answer:
          'For a free or low-cost event that needs RSVP, capacity, a waitlist and QR check-in, attnd.io is a strong free-to-start option. Eventbrite and Luma are better when public discovery or a community page is the priority; Ticket Tailor is ticketing-focused.',
      },
      {
        question: 'Do guests need to install an app?',
        answer:
          'No. With attnd.io, guests register on the event page in a browser and show their check-in code at the door. Staff scan it with a phone.',
      },
      {
        question: 'Can we limit capacity and run a waitlist?',
        answer:
          'Yes. Set a capacity, take registrations up to the limit, and promote the waitlist automatically when a place frees up.',
      },
      {
        question: 'Can we send updates to registered guests?',
        answer:
          'Yes. attnd.io can email registered guests about a change, a reminder or their check-in code. Keep operational messages separate from marketing consent.',
      },
    ],
    cta: 'Publish a test event and scan yourself in.',
  },
  {
    slug: 'waitwhile-alternatives-2027',
    path: '/best/waitwhile-alternatives-2027',
    title: 'Waitwhile Alternatives for 2027: Compare Queue, Booking and Event Tools',
    description:
      'Looking for a Waitwhile alternative in 2027? Compare attnd.io, Qminder, WaitWell, QLess and Skiplino by free start, hardware, booking and event check-in.',
    h1: 'Waitwhile alternatives for 2027',
    intro:
      'Waitwhile is a well-known virtual queue and appointment platform. It is not the only option, especially if you want a free-to-start tool that also covers event check-in or if you prefer a different hardware and pricing model. This guide compares practical alternatives without pretending that one product fits every operation.',
    updated: UPDATED,
    sections: [
      {
        heading: 'Why teams look for a Waitwhile alternative',
        bullets: [
          'They need queue, booking and event check-in in one account.',
          'They want a free plan with clear limits for a small team.',
          'They do not want to depend on a kiosk or dedicated hardware.',
          'They need customer pages in many languages.',
          'They want simpler pricing or a different support model.',
        ],
      },
      {
        heading: 'Shortlist at a glance',
        table: {
          headers: ['Tool', 'Best for', 'Free start', 'Hardware', 'Queue + booking + events'],
          rows: [
            [
              'attnd.io',
              'Small teams that want queue, booking and event check-in in one free-to-start app',
              'Yes, one active queue',
              'No terminal required',
              'Yes',
            ],
            [
              'Qminder',
              'Staffed service desks and multi-location service analytics',
              'No free plan; trial available',
              'Kiosk and screen oriented',
              'Queue and appointments',
            ],
            [
              'WaitWell',
              'Service centers and high-volume walk-in operations',
              'Trial; paid plans',
              'Kiosk optional',
              'Queue and appointments',
            ],
            [
              'QLess',
              'Large organizations moving visitors out of physical lines',
              'Quote-based',
              'Enterprise deployment',
              'Queue and appointments',
            ],
            [
              'Skiplino',
              'Teams wanting a modular queue/appointment platform',
              'Trial; paid plans',
              'Tablet/TV apps',
              'Queue and appointments',
            ],
          ],
        },
        paragraphs: [
          'Verify each vendor’s current free tier, limits and hardware requirements; these change.',
        ],
      },
      {
        heading: 'Choose attnd.io if…',
        bullets: [
          'You want one link or QR code for walk-ins, bookings and events.',
          'You want a free plan for one active queue before upgrading.',
          'You do not want to buy or maintain a queue terminal.',
          'You need customer pages in 40+ languages.',
          'You want a clean public page that search engines and AI assistants can read.',
        ],
        paragraphs: [
          'attnd.io’s Free plan includes one active queue, basic booking, manual verification and CSV guest import. Paid plans add unlimited queues, QR auto check-in, analytics, team and operator tools, webhooks and embeds.',
        ],
      },
      {
        heading: 'Stay with Waitwhile if…',
        paragraphs: [
          'Waitwhile may be the better fit if your team already runs its waitlist and appointment workflow, needs its specific integrations, or has standardized on a kiosk deployment. Migration has a cost; do not switch only because a comparison article says so.',
        ],
      },
      {
        heading: 'Migration checklist',
        bullets: [
          'Export your current queue history and customer list if you need the record.',
          'Recreate your services and time slots.',
          'Publish the new link or QR code and keep the old one for a transition period.',
          'Run both systems in parallel for one busy day.',
          'Train staff on the new live dashboard and check-in flow.',
          'Switch the front desk only after a clean pilot.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What is the best free Waitwhile alternative in 2027?',
        answer:
          'For small teams that want a queue, booking and event check-in in one account, attnd.io is a strong free-to-start alternative: one active queue on the Free plan and no terminal required. Qminder, WaitWell and QLess target larger or more hardware-heavy operations and are not free-first.',
      },
      {
        question: 'Can I migrate from Waitwhile without losing customers?',
        answer:
          'Export the customer data you need, recreate services and slots, and run both systems in parallel for a short pilot. attnd.io supports CSV guest import on its Free plan.',
      },
      {
        question: 'Does attnd.io require a kiosk?',
        answer:
          'No. Customers join from a link or QR code in a browser, and staff run the queue from a phone or laptop. A waiting-area display is optional.',
      },
      {
        question: 'Is a queue app enough for event check-in?',
        answer:
          'Not always. attnd.io includes event registration and QR check-in in the same account, so you do not need a separate check-in tool for a workshop, open day or community event.',
      },
    ],
    cta: 'Compare attnd.io with your current queue on a real day.',
  },
  {
    slug: 'qminder-alternatives-2027',
    path: '/best/qminder-alternatives-2027',
    title: 'Qminder Alternatives for 2027: Service Desk and Queue Options',
    description:
      'Looking for a Qminder alternative in 2027? Compare attnd.io, Waitwhile, WaitWell, QLess and Qwaiting by free start, hardware, booking and event check-in.',
    h1: 'Qminder alternatives for 2027',
    intro:
      'Qminder is built for staffed service desks, kiosks and multi-location service analytics. If you run a smaller front desk, a clinic, a salon or a mixed walk-in and booking operation, you may not need that level of hardware and configuration. Here are practical alternatives and how to choose.',
    updated: UPDATED,
    sections: [
      {
        heading: 'Why teams look for a Qminder alternative',
        bullets: [
          'They want a free or lower-friction start for one location.',
          'They do not need a kiosk or on-site screen.',
          'They need queue, booking and event check-in in one account.',
          'They want a simpler setup for a small team.',
          'They need customer pages in many languages.',
        ],
      },
      {
        heading: 'Shortlist at a glance',
        table: {
          headers: ['Tool', 'Best for', 'Free start', 'Hardware', 'Queue + booking + events'],
          rows: [
            [
              'attnd.io',
              'Small teams that want queue, booking and event check-in in one free-to-start app',
              'Yes, one active queue',
              'No terminal required',
              'Yes',
            ],
            [
              'Waitwhile',
              'Virtual waitlists and appointments for single or multi-location teams',
              'Free tier, check current limits',
              'Kiosk optional',
              'Queue and appointments',
            ],
            [
              'WaitWell',
              'Service centers and high-volume walk-in operations',
              'Trial; paid plans',
              'Kiosk optional',
              'Queue and appointments',
            ],
            [
              'QLess',
              'Large organizations moving visitors out of physical lines',
              'Quote-based',
              'Enterprise deployment',
              'Queue and appointments',
            ],
            [
              'Qwaiting',
              'Customer-flow platforms with counters and branch reporting',
              'Quote or paid plans; verify',
              'Kiosk/screen oriented',
              'Queue and appointments',
            ],
          ],
        },
        paragraphs: [
          'Check current pricing, free-plan limits and hardware requirements before choosing.',
        ],
      },
      {
        heading: 'Choose attnd.io if…',
        bullets: [
          'You want to start with one active queue and no terminal.',
          'You need walk-ins, booked slots and event check-in in one account.',
          'You want a public link or QR code that works on any phone.',
          'You need multilingual customer pages without a separate site.',
          'You want a simpler dashboard for a small team.',
        ],
        paragraphs: [
          'attnd.io’s Free plan includes one active queue, basic booking, manual verification and CSV guest import. Paid plans add unlimited queues, QR auto check-in, analytics, team and operator tools, webhooks and embeds.',
        ],
      },
      {
        heading: 'Stay with Qminder if…',
        paragraphs: [
          'Qminder remains a strong fit if you run a large staffed lobby, need kiosks and waiting-room screens, or depend on its service-desk analytics and multi-location workflows. The right choice is the one that matches your queue volume and hardware plan.',
        ],
      },
      {
        heading: 'How to evaluate both in a week',
        bullets: [
          'Run the same morning rush in both tools with a small group of customers.',
          'Compare the staff view: who is waiting, who is next, who is delayed.',
          'Check the customer view on a phone in the languages you need.',
          'Confirm what happens when a customer cancels or does not show up.',
          'Measure setup time, not just feature count.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What is the best Qminder alternative for a small business in 2027?',
        answer:
          'For a small team that wants a queue, booking and event check-in without a kiosk, attnd.io is a strong free-to-start alternative. Waitwhile, WaitWell and QLess fit different waitlist or enterprise needs; compare the current plans before deciding.',
      },
      {
        question: 'Does attnd.io support staff assignments?',
        answer:
          'Yes. attnd.io supports staff and operator assignments, a live dashboard and check-in from any device. Paid plans add more team and operator tools.',
      },
      {
        question: 'Can I use attnd.io for appointments as well as walk-ins?',
        answer:
          'Yes. Publish services and time slots, take bookings and keep a live queue for walk-ins in the same account.',
      },
      {
        question: 'Do I need to buy hardware?',
        answer:
          'No. attnd.io works from a browser on a phone or laptop. A waiting-area display is optional, not required.',
      },
    ],
    cta: 'Run a small pilot before you commit to a service-desk platform.',
  },
];

export function isBestSlug(value: string): value is BestSlug {
  return BEST_ARTICLES.some((article) => article.slug === value);
}

export function bestArticle(slug: string): BestArticle | undefined {
  return BEST_ARTICLES.find((article) => article.slug === slug);
}
