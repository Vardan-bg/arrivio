# attnd.io Use Cases — businesses and events we onboard and advertise to

Status: working catalog (outreach + onboarding + launch seeding)
Last updated: 2026-10-09

This file lists the concrete business and event types attnd.io targets, grouped by
the browse categories in `src/lib/constants/categories.ts`. It is the source for
outreach lists, onboarding demos, and the seed content of a new city.

## How to read this

- **Booking** — the customer picks a date and time. Capacity is per service
  (one operator = one concurrent slot). Hooks: reminders, freed-slot watching
  (premium), pay-at-venue price display.
- **Attendance** — a dated event with RSVP and QR check-in. Hooks: public event
  page (guest RSVP without an account), capacity + waitlist, roster, no-show
  tracking, calendar file, analytics.
- **Both** — one organization can run several queues: appointments day-to-day
  plus events when they happen.
- A business fits one primary category (single choice at creation). When two
  fit, pick the one a customer would search for — e.g. a yoga studio is
  Sports & Outdoors, not Health.

Category values in `backticks` are the stored `queues.category` values; labels
are the customer-facing names.

---

## 1. Health & Wellness `healthcare`

Hook: "No more phone tag — patients book checkups and treatments online, see
the price up front, and get a reminder before the visit."

| Business type | Mode | Flow |
| --- | --- | --- |
| Dental & orthodontic clinics | Booking | each chair = a service; checkups, cleanings, braces visits |
| GP / family medicine | Booking | doctor = service, standard slot length |
| Pediatricians | Booking | parent books child's visit |
| Physiotherapy & rehabilitation | Booking | therapist = service |
| Chiropractic & massage | Booking | therapist/cabinet slot |
| Beauty salons (hair, nails, brows, lashes) | Booking | master = service; flagship use case |
| Barbershops | Booking | barber = service |
| Spas & wellness centers | Booking | treatment rooms / therapists |
| Tattoo & piercing studios | Booking | artist = service, longer slots |
| Optometry & eye clinics | Booking | eye exam slots |
| Diagnostic labs & blood draw points | Booking | morning draw slots, fasting reminders |
| Pharmacy consultations | Booking | pharmacist consult slots |
| Veterinary clinics | Booking | vet = service |
| Psychology / therapy / counseling | Booking | therapist = service, recurring visits |
| Cosmetology & aesthetic medicine | Booking | procedure room slot |
| Hearing care | Booking | fitting & test slots |
| Blood donation drives | Attendance | capacity + timed arrival, walk-in scan at door |
| Free screening / check-up days | Attendance | capacity-limited registration |
| Health & nutrition seminars | Attendance | talk + Q&A roster |
| CPR / first-aid training courses | Attendance | dated course sessions, certificates |

---

## 2. Government & Public Services `government`

Hook: "Take appointments for counters that always have lines — citizens arrive
at a reserved time instead of queueing at 8am."

| Business type | Mode | Flow |
| --- | --- | --- |
| Municipal one-stop service centers | Booking | counter/service slots (permits, certificates) |
| Passport & visa centers | Booking | document submission slots |
| Driver licensing centers | Booking | theory and practical exam slots |
| Tax authority offices | Booking | consultation slots |
| Social security / pension offices | Booking | case appointment slots |
| Notary offices | Booking | signing slots |
| Public libraries | Booking | study room / computer / desk reservations |
| Post offices (large parcels) | Booking | pickup window slots |
| Public hearings & town halls | Attendance | RSVP, capacity, check-in at entrance |
| Public consultations | Attendance | registration before the session |
| Community council meetings | Attendance | resident check-in |

---

## 3. Finance & Insurance `finance`

Hook: "Advisor meetings by appointment — no walk-in waiting, no double-booked
consultants."

| Business type | Mode | Flow |
| --- | --- | --- |
| Bank branches | Booking | advisor / desk appointment slots |
| Mortgage & loan consultations | Booking | specialist = service |
| Microfinance & credit unions | Booking | officer slots |
| Insurance offices | Booking | policy and claims appointments |
| Tax & accounting advisors | Booking | consultation slots (seasonal peaks) |
| Investment / wealth advisors | Booking | portfolio sessions |
| Financial literacy workshops | Attendance | seminar RSVP |
| Shareholder / investor meetings | Attendance | registered attendance, check-in |

---

## 4. Education & Classes `education`

Hook: "Tutors, schools and courses fill their calendar without a scheduling
spreadsheet; open days and workshops get real RSVPs."

| Business type | Mode | Flow |
| --- | --- | --- |
| Private tutoring (school subjects, entrance prep) | Booking | tutor = service, 1:1 slots |
| Language schools | Both | trial lessons (Booking) + group courses (Attendance) |
| Test prep (TOEFL, SAT, IELTS) | Both | 1:1 (Booking) + exam sessions (Attendance) |
| Music & art lessons | Booking | teacher = service |
| Driving schools | Booking | instructor + car = service |
| University academic advising / office hours | Booking | advisor slots |
| Kindergarten & daycare | Both | facility tours (Booking) + parent meetings (Attendance) |
| Open days (schools, universities, camps) | Attendance | visitor registration + check-in |
| Courses & bootcamps (multi-day) | Attendance | one occurrence spanning days; roster |
| Workshops & masterclasses | Attendance | single-session capacity |
| Lectures & seminars | Attendance | audience RSVP |
| Graduations & ceremonies | Attendance | guest capacity, seating-free simple check-in |
| Exam sessions | Attendance | seat-limited registration |
| Summer / winter camps | Attendance | weekly occurrences, per-week capacity |
| Parent-teacher meetings | Attendance | slot-limited group sessions |
| Dance schools & martial arts academies | Both | group classes (Attendance) + private lessons (Booking) |

---

## 5. Shopping & Retail `retail`

Hook: "Stop losing customers to the fitting-room wait — take appointments for
repairs, fittings and consultations, and run sample sales with timed entry."

| Business type | Mode | Flow |
| --- | --- | --- |
| Electronics & phone repair | Booking | diagnostics drop-off slots |
| Tailors & alteration studios | Booking | fitting appointments |
| Jewelry (custom orders, engraving) | Booking | consultation slots |
| Furniture & interior design | Booking | design consultation |
| Car dealerships | Booking | test drive slots |
| Bakeries (custom cakes) | Booking | consultation + pickup slots |
| Florists (event orders) | Booking | order consultation |
| Bike shops (repairs) | Booking | workshop slots |
| Shoe / watch repair | Booking | drop-off slots |
| Equipment rental (bikes, cameras, tools) | Booking | pickup / return windows |
| Sample sales & warehouse sales | Attendance | timed entry via check-in |
| Product launches in-store | Attendance | capacity + roster |
| Pop-up shops & flea markets | Attendance | vendor / visitor registration |

---

## 6. Food & Drink `food`

Hook: "Reserve tables and tasting seatings, sell out cooking classes and
brewery tours — with a roster you can actually scan at the door."

| Business type | Mode | Flow |
| --- | --- | --- |
| Restaurants | Both | simple table reservations (Booking, see note) + event nights (Attendance) |
| Tasting menus & chef's table | Attendance | timed seatings, fixed capacity |
| Catering | Booking | consultation + tasting appointments |
| Banquet & event halls | Booking | venue viewing slots |
| Food trucks (pre-orders) | Booking | pickup window slots |
| Wine & cheese tastings | Attendance | seat-limited RSVP |
| Cooking classes & masterclasses | Attendance | kitchen capacity |
| Pop-up dinners | Attendance | timed seatings |
| Brewery, winery & distillery tours | Attendance | tour slots, capacity |
| Brunch & supper clubs | Attendance | recurring occurrences |

*Note: table reservations map a table to a service; the current capacity model
(operator = concurrent slot) fits it, but restaurant floor management is a v2
refinement — sell it as "simple reservations", not a floor plan.*

---

## 7. Music, Arts & Nightlife `entertainment`

Hook: "Clubs know who's coming, studios sell every hour, galleries and theatres
check in guests in seconds."

| Business type | Mode | Flow |
| --- | --- | --- |
| Recording & rehearsal studios | Booking | studio time slots (flagship — sells every hour) |
| Concert & live music nights | Attendance | capacity + QR check-in at door |
| DJ nights & club events | Attendance | recurring occurrences |
| Karaoke nights | Attendance | capacity |
| Open mic & poetry nights | Attendance | performer + audience signup |
| Comedy shows | Attendance | seat capacity |
| Theatre & dance performances | Attendance | guest list / check-in |
| Film screenings & premieres | Attendance | RSVP |
| Art exhibitions & gallery openings | Attendance | opening-night RSVP |
| Guided museum / exhibition tours | Attendance | timed tour groups |

---

## 8. Transport `transport`

Hook: "Book the inspection bay, the rental pickup, or the tour seat — no phone
calls, no clipboard."

| Business type | Mode | Flow |
| --- | --- | --- |
| Vehicle technical inspection | Booking | bay slots (peak demand) |
| Auto service & tire change | Booking | lift/bay slots |
| Car wash & detailing | Booking | wash bay slots |
| Car rental | Booking | pickup / return windows |
| City tours & excursions | Attendance | timed departures, seat capacity |
| Group trips & day tours | Attendance | tour registration |

---

## 9. Customer Service & Local Services `customer_service`

Hook: "Field visits and counter service on a calendar: the technician slot, the
SIM swap, the appliance repair — all booked, none forgotten."

| Business type | Mode | Flow |
| --- | --- | --- |
| Telecom branches | Booking | SIM / contract appointment slots |
| ISP & utility installs | Booking | technician visit windows |
| Warranty & service centers | Booking | intake slots |
| Utility billing offices | Booking | counter slots |
| Appliance & electronics repair | Booking | home-visit windows |
| Home cleaning services | Booking | cleaner = service |
| Pest control, locksmith, handyman | Booking | visit windows |
| Moving companies | Booking | survey + moving day slots |
| Product training / device workshops | Attendance | customer class RSVP |

---

## 10. Sports & Outdoors `sports`

Hook: "Every court, lane and class online — members book, cancel and get
reminded; tournaments check in with a scan."

| Business type | Mode | Flow |
| --- | --- | --- |
| Tennis / padel / squash courts | Booking | each court = a service; peak-hour slots |
| Football & basketball pitches | Booking | pitch = service, hourly |
| Swimming pools | Both | lane booking (Booking) + swim classes (Attendance) |
| Golf (driving range, tee times) | Booking | bay / tee slot |
| Billiards & bowling | Booking | table / lane booking |
| Climbing gyms | Both | timed entry slots (Booking) + courses (Attendance) |
| Personal training | Booking | trainer = service |
| Private coaching & academies | Booking | coach slots |
| Group fitness classes (CrossFit, HIIT, spin, Zumba) | Attendance | class capacity |
| Yoga & Pilates studios | Attendance | class schedule as occurrences |
| Tournaments & leagues | Attendance | participant registration + check-in |
| Marathons, runs, rides | Attendance | participant roster, check-in desk |
| Hiking & outdoor group trips | Attendance | capacity + emergency contact roster |
| Kids sports camps | Attendance | weekly occurrences |

---

## 11. Hobbies & Games `hobbies`

Hook: "Escape rooms and game tables sell every session, workshops fill seats,
and club nights get a real guest list."

| Business type | Mode | Flow |
| --- | --- | --- |
| Escape rooms | Booking | room = service, fixed-duration slots (flagship fit) |
| Board game cafes | Booking | table booking |
| VR arcades & gaming lounges | Booking | station slots |
| Axe throwing, darts, karaoke boxes | Booking | room / lane slots |
| Pottery & craft studios | Both | wheel/table slots (Booking) + workshops (Attendance) |
| Photography studios | Booking | session slots |
| Makerspaces | Booking | equipment time slots |
| Tournaments (chess, board games, esports) | Attendance | bracket registration + check-in |
| Quiz & trivia nights | Attendance | team registration |
| Book clubs & reading circles | Attendance | recurring occurrences |
| Craft workshops (candles, resin, ceramics) | Attendance | seat capacity |
| Photography walks & workshops | Attendance | group capacity |
| Anime / cosplay meetups & fan conventions | Attendance | registration + check-in |
| Collector fairs (coins, stamps, cards) | Attendance | vendor + visitor registration |
| Game nights / LAN parties | Attendance | station capacity |

---

## 12. Business & Networking `business`

Hook: "Meeting rooms book like hotel rooms; conferences, meetups and job fairs
get registration, rosters and check-in reports."

| Business type | Mode | Flow |
| --- | --- | --- |
| Coworking spaces | Both | day passes & meeting rooms (Booking) + community events (Attendance) |
| Business consultants | Booking | consultation slots |
| Law firms | Booking | consultation slots |
| Accounting firms | Booking | seasonal appointment slots |
| Recruitment agencies | Booking | interview slots |
| Conferences & summits | Attendance | ticket-free registration + check-in |
| Startup & tech meetups | Attendance | recurring occurrences |
| Pitch nights & demo days | Attendance | audience + investor roster |
| Job fairs | Attendance | candidate registration & check-in |
| Corporate training & workshops | Attendance | seat capacity |
| Chamber of commerce & industry events | Attendance | member RSVP |
| Product launch events | Attendance | invite list + check-in |

---

## 13. Community & Seasonal `community`

Hook: "Galas, clean-ups, festivals and holiday markets — registrations, rosters
and head counts without a spreadsheet."

| Business type | Mode | Flow |
| --- | --- | --- |
| Charity galas & fundraisers | Attendance | guest list, capacity |
| Volunteer days & clean-ups | Attendance | volunteer registration |
| Food drives / distribution | Attendance | timed pickup, capacity |
| Neighborhood & HOA meetings | Attendance | resident check-in |
| Cultural festivals | Attendance | visitor capacity |
| Holiday events (Christmas markets, Halloween) | Attendance | timed entry / vendor roster |
| Farmers markets | Attendance | weekly occurrence, vendor registration |
| School fairs & bake sales | Attendance | organizer-side registration |
| Pet adoption days | Attendance | visitor + adopter registration |
| Car meets & enthusiast gatherings | Attendance | participant registration |
| Community centers | Both | room booking (Booking) + programs (Attendance) |
| Venue & hall rentals | Booking | rental time slots |

---

## 14. Other `other`

Catch-all for anything that does not fit. If a vertical keeps landing here at
volume, we add a category value (additive, no migration of existing data).

---

## Not a fit (skip in outreach for now)

- **Ticket sales with online payment** — attnd.io takes no ticket money; paid
  items are displayed with "pay at the venue". No chargebacks, no payouts.
- **Seat maps / reserved seating** — capacity-based check-in only.
- **Hotels & accommodation** — room-night inventory is a different product.
- **Restaurant floor / table-map management** — simple reservations only.
- **Delivery & e-commerce orders** — not an orders product.
- **Recurring membership billing** — subscriptions are for accounts, not for a
  gym's members.
- **Walk-in-only "take a number" businesses** — the offer is scheduled booking
  or dated events. A business with no appointments and no events can still be
  served with frequent booking slots, but do not sell queue positions.

---

## Beachhead suggestion (do this first)

1. **Booking side, highest hit rate:** beauty salons & barbershops, dental
   clinics, sports courts — daily recurring demand, immediate visible value.
2. **Attendance side, highest hit rate:** clubs & live-music nights, escape
   rooms & hobby tournaments, workshops and classes — event organizers feel
   check-in pain at the door.
3. Seed one category at a time per district. A category page with 2 orgs looks
   dead; a category page with 15 orgs looks like a product.
