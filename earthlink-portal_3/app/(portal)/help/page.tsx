"use client";
import { useEffect, useRef, useState } from "react";
import Caps from "@/components/Caps";
import PageHeader from "@/components/PageHeader";
import { scrollTo } from "@/lib/motion";

// Plain-language guide, written for someone opening the app for the first
// time. One section per page, named and ordered the way the nav shows them,
// and every control is quoted by the label it carries on screen right now.
// Crew texts get a section of their own because they touch three pages.
const SECTIONS: { icon?: string; title: string; lines: string[] }[] = [
  {
    title: "Home",
    lines: [
      "Under the title: the day, a hello, and the three numbers that need action: Payment not received, Not invoiced yet, Payroll to do. Tap a number to go where you fix it. The Today line says who is on the job and who still needs a text.",
      "The four buttons under it are the everyday jobs: Enter today's hours, Fill out a walk sheet, Make an invoice, See the releases.",
      "The cards below show what needs attention: money to chase, walk sheets not delivered, and payroll that's short. Tap a row to open it.",
      "Each card opens the page where you fix it: Invoice Package for the money, Proposals for the walk sheets, Payroll for the hours.",
    ],
  },
  {
    icon: "📄", title: "Releases",
    lines: [
      "Every NYCHA release lives here: paid, to chase, or waiting on payroll.",
      "Tap + Add release → From release PDFs and pick the release PDFs. The portal reads them and fills everything in.",
      "From a folder of PDFs (also under + Add release) takes a whole contract folder at once. It opens each PDF to read which release it really is and files it on that release.",
      "You get a list to check before a single file uploads. Fix anything it wasn't sure about right there.",
      "A release in the folder that isn't in the portal yet is created from its own PDF: development, amount, work order and required hours. It shows as NEW in the list first.",
      "Attaching also reads the line items out of each release PDF, so Invoice and SOS form (NYCHA's Statement of Services) appear in the row's ⋯ menu by themselves.",
      "Paid releases are left exactly as they are. Line items you already have, or edited by hand, are never overwritten.",
      "From a contract sheet (Excel) imports the contract's own sheet. Releases already here are updated; releases not on the sheet are removed, paid ones kept.",
      "The chips on each row show how far along it is: walk sheet → release PDF → payroll → invoiced → paid.",
      "The stamps on a row are buttons. PAYROLL TO DO flips to PAYROLL DONE. When NYCHA pays, tap NOT RECEIVED: it becomes RECEIVED and the release moves to the Received list.",
      "Hours check lists every release with required hours against the hours logged on the Payroll tab. HOURS OK means it meets the NYCHA minimum; SHORT 19H says how much is missing.",
      "Documents (in the row's ⋯ menu) holds the release PDF, the walk sheet and any job photos. Line items edits what the SOS form and the invoice use.",
      "Tools (⋯ at the top) has ⬇ Release list (Excel), Rename contract… and Fix duplicates in this contract….",
    ],
  },
  {
    icon: "📬", title: "NYCHA POs",
    lines: [
      "Every NYCHA PO on one card: the work, where it is and how far along it is. No prices here. Those stay on Releases, Proposals and Invoice Package.",
      "NYCHA's PO is its release, so every release is here by itself, and a proposal waits here until its PO comes. A release with only a number on it shows up once there is something on it.",
      "To do is work that isn't done yet. Waiting is proposals with no PO yet. Done is finished and not paid. Paid is paid.",
      "Tap ⬆ Upload NYCHA PO and pick the PDFs NYCHA sent, one or many (one PDF with several POs in it is fine too). The portal makes the PO, finds the proposal it came from (same development, lines and total) and makes its work order. The wrong one? Open the PO and pick another under Proposal.",
      "When it can't tell which proposal a PO is from, the card says Which proposal? or shows the likely one with a question mark. Open it and tap the one.",
      "Only have the number? Tap Enter PO number on the proposal. The PO is made from the proposal's lines, and NYCHA's PDF can be uploaded later.",
      "⬇ Work order is the paper NYCHA signs: the work, what was delivered, and lines for a name, a signature and a date. Its boxes can still be typed in.",
      "The work comes from the proposal, or from Buildings on Releases when it is written there (Roof door, or B2 4A countertop). Tap a PO to write it your own way, and what was delivered, one item to a line (2 Water Station). It saves as you go, and the work order follows.",
      "Write the work is the button while nothing says what the work is. The address starts as the development's office when that is all NYCHA's PDF says, so put the building and apartment.",
      "✓ Done marks the work done on the last day the crew was there. If no crew day is on the schedule it asks what day, because the SOS prints it. Add the signed copy (⋯) keeps a photo or PDF of the signed paper on the PO and marks it done too. If the crew texted it, pick it from the PO's photos.",
      "SOS form opens NYCHA's Statement of Services with the PO number, the day and the work already in it. Once it's downloaded the card counts the days, and ✓ Paid is the button. On work that was finished before this page, ✓ Paid is the button right away and the SOS form is in ⋯. Not paid yet (⋯ on the Paid tab) takes that back.",
      "Put it on the schedule (⋯) opens Schedule on the next work day with that release ready for a crew, and the work written in.",
      "NYCHA pays by its PO, so when its PDF comes in with other lines than the proposal had, the invoice goes by the PO. If the two still differ, the card says so.",
      "NYCHA said no (⋯) moves a proposal to Turned down, at the bottom of Waiting. Bring back puts it on the list again.",
    ],
  },
  {
    icon: "📗", title: "Price Book",
    lines: [
      "The NYCHA price list for each contract. Pick the price book, then Upload price sheet (⋯) once. Walk sheets and invoices pull their prices from here.",
      "+ Add line adds a line by hand. Each row's ⋯ menu has Edit line and Delete line….",
    ],
  },
  {
    icon: "📋", title: "Proposals",
    lines: [
      "NYCHA walk sheets, for pricing a job during a walk-through.",
      "Tap + New walk sheet, pick the contract, and type quantities next to the work lines. It saves as you go.",
      "Search for any line by name (“cabinet”, “paint”).",
      "📝 Paste notes takes the whole note for a development off the phone: a line with the building and apartment, then one item per line.",
      "It makes one walk sheet per apartment, priced from the move-out contract's price book.",
      "A line the list can't match is shown before the sheet is made, so you can add it by hand.",
      "Upload survey PDF (⋯) reads the foreman's survey PDF into a walk sheet the same way. ⬇ Blank survey form (PDF) is the form to fill on site.",
      "Preview and print shows the finished sheet; ⬇ Walk sheet (Excel) downloads it in the NYCHA layout.",
      "Add to release… (in a sheet's ⋯ menu) turns the walk sheet into a release when the work is approved. Open its PO (same menu) shows it on the POs tab.",
      "The stamp on each sheet says where it is: Draft, In a release, Sent, Invoiced or Declined.",
    ],
  },
  {
    icon: "🧾", title: "Invoice Package",
    lines: [
      "Pick a contract to see everything NYCHA still owes on it, with how many days each invoice has been out.",
      "Invoice (in a release row's ⋯ menu) makes the NYCHA invoice for a release.",
      "⬇ Invoice package (PDF) (same menu) puts the invoice and every package document into one PDF. ⬇ All packages (n, zip) does the whole contract.",
      "Preview statement shows the Statement of Account. Every document can be printed (Print or save as PDF) or downloaded as Excel.",
      "The package documents card keeps this contract's copy of each form: Upload this contract's copy, Replace this contract's copy, or Use the standard copy.",
    ],
  },
  {
    icon: "🏢", title: "PACT Billing",
    lines: [
      "Private partner work: POs, proposals, invoices.",
      "Tap 📄 Upload PO or proposal and the job builds itself from the purchase order: address, contacts, work lines and amount.",
      "The ⋯ beside it has Upload a folder of proposals, ⬇ Proposal template (Word), + Type one in and Renumber invoices….",
      "Admin 1 also finds Add test POs there: three throwaway POs to try texting and photos on. Delete test POs takes them off.",
      "Tap a row to open the job. Take 📷 Before photos when you start and 📷 After photos when you finish.",
      "⬇ Photos (PDF) (on the open job, and under Documents) puts a job's before and after pictures on one PDF with the job on top, ready to send out.",
      "Pictures are made small on their own: usually each one under 1 MB, and a photos PDF, an invoice package or a photo zip under 10 MB, so it goes through by email. Admin 1 sees and changes both numbers in Settings → Pictures. Videos, POs and other papers stay as they are.",
      "Work lines are what gets billed. + Add line if the job runs past what the PO listed; a removed line comes back with Undo.",
      "Sales tax is never a work line. The invoice and the proposal add it once, under the total, at the job's Sales tax %. A PO's own Sales Tax line only sets that rate.",
      "A PO read in is priced the way the work is billed: plaster and sheetrock by the square foot, and they bring their primer and paint by the room.",
      "On Fairstead and Boulevard jobs sheetrock goes by the sheet, not by the square foot. A sheet is 4 by 8 feet, so 120 square feet on a PO go on as 4 sheets. Their electrician goes by the hour: 1 hour goes on unless the PO says how many, so put in the real number. Painting a building's hallway is one price for the whole building, however many floors.",
      "Paint and primer on their own go by the room; a door by the door.",
      "An apartment-size paint (“paint 2 bedroom 1 bath apartment”) is at the apartment price. A price the PO itself prints is kept as printed.",
      "Fairstead and Boulevard jobs are priced from their own lists. When their PO says HQS, a wall, a ceiling or a whole room is one price from the HQS sheet, so nobody has to measure it. Every wall is billed: 4 walls on the PO are 4 times the price of a wall. Walls with no number go on as 2, so put in the real number.",
      "These rules run only when a PO is first read in, or re-read with Re-read the PO on the open job. A job already here, or typed in by hand, stays as entered: opening it only puts a price on a line that has none, and plaster with no price brings its primer and paint.",
      "Price from list checks the job against the price list: it adds work the PO asks for that is missing, and puts the list's price on the lines the portal wrote. A price or words you typed and square feet you put in stay as they are (a price or words typed before December 23, 2026 can still change, so check those). Words for other work on the list, like a closet door typed over an apartment door, bring that work's price unless you typed the price too. An invoiced or paid job asks you first, and Undo puts the lines back.",
      "On an older job Price from list also trades lines the portal wrote before for the right ones, like an apartment door for the closet door, or plaster, primer and paint for the one HQS price.",
      "Papers (on the open job) is what the portal writes: ⬇ Proposal + invoice, View proposal, ⬇ Proposal (PDF), ⬇ Proposal (Word), ⬇ Invoice package (PDF) and Edit invoice.",
      "⬇ Invoice package (PDF) makes one PDF with the invoice, the PO and all the photos, ready to send.",
      "Documents (in the row's ⋯ menu, or the 📎 count on the row) is what you attached or the crew texted in.",
      "MARK WORK DONE on the open job flips to WORK DONE ✓. The row then shows READY TO INVOICE until the invoice goes out.",
      "Open on Schedule (in the row's ⋯ menu) jumps to the PO on the PACT Schedule, where the crew is picked.",
      "Admin 2 works this page without prices: POs, photos and quantities, no money.",
    ],
  },
  {
    icon: "📅", title: "PACT Schedule",
    lines: [
      "Every PO with a day sits on this calendar, in a Month, Week or Day view. Drag a job to move it.",
      "+ Add PO → Upload a PO (PDF or letter) reads a PO straight onto its day. + Type one in adds one by hand.",
      "A PO with no day waits in the + Put a job on box under the calendar. Tap it to put it on the selected day.",
      "Open a day to see its jobs as cards. 📱 Who's going? on a card is where you pick the crew.",
      "📱 Text crew sends each of them the address, the apartment, the day and the work, in their own language. Send it later… picks a time instead, before noon on the job's day at the latest.",
      "A job that takes more than one day: set Days on its card (− and +). It runs Monday to Saturday, a Sunday is skipped, and it shows on each of its days as day 1/3, 2/3, 3/3.",
      "Mark work done on a card flips to WORK DONE ✓. A card marked ⚠ NOBODY HOME needs a new day. ⚠ NOT MARKED DONE means its days have passed and nobody said it was finished.",
      "🏢 Billing jumps back to PACT Billing.",
    ],
  },
  {
    title: "Schedule",
    lines: [
      "NYCHA crews by day. Pick the day (Today, Tomorrow or the Day box), then + Add a release to this day.",
      "Write the work, then Add worker for everyone going. Map finds the address: type it, check the pin, tap Use this location. The crew's text then carries a tap-to-navigate map link.",
      "📱 Text crew messages the whole crew in one tap: the day, the release number, the address with its map link and the work. Send it later… picks a time, before noon on that day at the latest.",
      "TEXTED ✓ shows who's been told, NOT TEXTED who hasn't. Resend re-sends one person; the row's ⋯ menu clears a TEXTED mark or removes someone from the day.",
    ],
  },
  {
    title: "Crew texts",
    lines: [
      "Photos, measurements and “nobody home” all come back by text to the company number. Settings → System → Run system check shows what is switched on and how to switch on the rest.",
      "With the company number connected, texts go out silently from that number. Without it, a group text opens on your phone.",
      "Workers answer the crew text with photos or videos, as many as they like in one reply (up to ten per text, the phone's own limit).",
      "Everything a worker sends goes in BEFORE, unless they say AFTER. Three ways: the word AFTER (or done, terminado, después) typed with the photos; AFTER texted first, then the photos within half an hour (they go on the job the answer names); or the photos first, then AFTER within 15 minutes (the photos they just sent move to AFTER, even ones still waiting for their job's number). Words like “almost done”, “listos para empezar” or “back after lunch” don't count. Nothing else ever makes a photo an AFTER photo.",
      "On the job, the photos and videos sit in folders: 📁 Before, 📁 After, 📁 Nobody home (a closed door) and 📁 Other photos. Open one to see them (a video plays), or download a folder, or all of them in folders, as a zip.",
      "When a phone splits one reply into several texts, the first is answered and one last text gives the full count.",
      "Photos land on the job that worker is on that day, or the PO they type in the text. They get a text back naming the job by its address and PO.",
      "A worker on two jobs that day: BEFORE photos go to the job they were texted about last, or the thread's own job. Finished work never marks a job done on a guess: the worker is asked which job, by number and address, and their answer puts the photos there.",
      "Photos the portal can't place wait in the 📱 From the crew card on both Schedule tabs. Pick the job there; Wrong job? moves a batch; Throw away removes one. AFTER photos moved off a job take its work-done mark with them.",
      "A PACT job runs as one thread. The crew text gives the address and a map, then says: when you get there, reply with photos (they go in BEFORE); when you finish, send the photos with the word AFTER. The crew is never asked for square feet.",
      "A job of more days asks for BEFORE and AFTER photos every day. Each morning from day 2 the crew gets “Today is day 2 of 3”. The job is marked work done only with the last day's AFTER photos (or ALL DONE, when it's finished early).",
      "A worker who texts a measurement anyway (“plaster 120 sf”) still has it put on the job's line, so the proposal and the invoice carry it. 📱 From the crew shows each measurement that came in.",
      "AFTER photos on the job's last day mark it work done. It shows READY TO INVOICE on PACT Billing. A worker who texts NOT DONE takes the mark back and the job runs one more work day, Monday to Saturday, with the same crew, who are all texted the new day. 📱 From the crew shows every NOT DONE.",
      "DONE (or TERMINADO) within 15 minutes of photos sent with no word: those photos move to AFTER, and on the job's last day it's marked done. If those were the day's first photos (the arrival), nothing moves: the worker is asked to reply AFTER if they're the finished work. DONE with no photos: the worker is asked to send the photos of the finished work, and the next ones they send go in AFTER on that job. ALL DONE right after photos does both: they move to AFTER and the job ends early. Photos captioned “not done yet” never mark a job done.",
      "No AFTER photos on a job's last day and nobody said anything? The next morning the crew is asked “Did you finish it yesterday? Reply DONE or NOT DONE”, and 📱 From the crew shows ⏳ Finished? until someone answers. DONE marks it done; NOT DONE adds the next work day.",
      "Anything else a worker texts (a question, “need 2 more buckets”) shows in 📱 From the crew, and a worker texting the number is told the office will see it. “OK” and “thanks” are let be.",
      "A number is only believed when it is clearly a measurement. A job number, an apartment number, a time or a count of pictures is never written as square feet.",
      "A line that already has a number is only changed by one with its unit (“plaster 130 sf”). Anything unclear is asked about, not guessed.",
      "Want to be in the thread yourself? Run system check says how. With a local company number, each crew text then becomes one group thread with you, the workers on that job and the company number.",
      "Their photos, DONE, NOT DONE and “no” land in that thread and the portal answers there, so you can chime in. A crew that reads two languages gets both in one message. A text for only part of the crew (a worker added later, a Resend) goes to them one to one instead, so nobody is texted twice.",
      "If the company number can't make a thread (a toll-free number can't group-text), every text is copied to your phone instead: “Sent to Jose: …”, “From Jose: …”, “Reply to Jose: …”.",
      "TEXTED ✓ means the company number took the text, not that the worker's phone got it.",
      "If a text didn't go through, the message on screen says why: a number that texted STOP, a trial account, a number not registered yet.",
      "Nobody home? The worker texts back “no” (or “nobody home”, “nadie”, “NO 2205”, a photo of the door with NO). The job gets a ⚠ NOBODY HOME mark on the calendar and in 📱 From the crew. If someone on the crew gets in later and sends photos, the mark comes off.",
      "The worker is texted their next job right away: another one they have today, or the next day's job moved up to today. A job with other workers on it who weren't at that door stays on its day, so nobody is moved without being told.",
      "Give the missed job a new day and the mark comes off by itself. On a PACT job the notice has a day box and a Move it and text the crew button that does both at once.",
    ],
  },
  {
    title: "Payroll",
    lines: [
      "Tap the one big button, Make payroll.",
      "Make payroll opens this week and brings the crew over from last week. Add a release, add its workers, type each day's hours.",
      "A week runs Saturday to Friday and is named by the Friday it ends on. Sat and Sun hours are overtime.",
      "The Classification box next to each name is checked against the release's minimums.",
      "Under each release a stamp per classification shows the hours logged against the NYCHA minimum: HOURS OK, or SHORT 4H when it still needs more.",
      "⬇ Weekly sheet (Excel) downloads the paper-style sheet. The PAID stamps track who's been paid; tap NOT PAID when someone is.",
      "Crew list (Settings → Crew) holds each worker's phone number and the language for their texts. Enter them once and both Schedule tabs text them with one tap.",
      "Certified payroll (top of the Payroll tab) turns the payroll company's PDFs into the CSV eComply takes. Upload payroll PDFs, check the rows, download. Nothing on that page is saved.",
    ],
  },
  {
    title: "Settings",
    lines: [
      "Company letterhead: name, address and license, the way they print on every document.",
      "Contract names: what the dropdowns call each contract.",
      "Crew: phone numbers and the language for texts. Enter each worker once.",
      "Invoice package details: the wording on the package documents.",
      "Line items & prices: what a PO turns into, with Fairstead's and Boulevard's HQS sheet room by room. Find a line by typing part of its name. Show PO wording lets you add words a PO might use.",
      "Pictures: the most one picture may weigh, and the most a file of pictures may weigh. Empty the box for the usual number.",
      "Users & roles: who can sign in, and as what. Admin 1 sees everything; Admin 2 works PACT without prices.",
      "System: storage, backup, system check. Run system check verifies the database (every row should be green) and shows what is switched on for texting and how to switch on the rest.",
      "⬇ Full backup (Excel) downloads everything in one file. Re-read descriptions reads a PO's description again from its PDF when the first read cut it short.",
    ],
  },
  {
    title: "Good to know",
    lines: [
      "Everything saves by itself as you type.",
      "Everything updates on its own. If someone enters hours on their phone, you see it on yours without refreshing.",
      "Deleting always asks “are you sure” first.",
      "If something looks stuck, pull down to refresh once. If it is still stuck, tell Rajbir.",
    ],
  },
];

// a section's anchor is its title as a slug ("PACT Billing" -> "pact-billing")
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
// where a section counts as "the one being read": its top has passed the sticky bars
const READ_LINE = 110;

export default function Help() {
  const [active, setActive] = useState(slug(SECTIONS[0].title));
  const strip = useRef<HTMLDivElement>(null);

  // the lit chip follows the reader down the page: the last section whose top
  // has gone under the sticky bars (and under the strip itself, on a desk)
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const line = Math.max(READ_LINE, (strip.current?.getBoundingClientRect().bottom ?? 0) + 8);
        let cur = slug(SECTIONS[0].title);
        for (const s of SECTIONS) {
          const el = document.getElementById(slug(s.title));
          if (el && el.getBoundingClientRect().top <= line) cur = slug(s.title);
        }
        setActive(cur);
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);

  // on a phone the strip scrolls sideways: the lit chip is brought into view
  // (sideways only; the page itself is never pulled back up to the strip)
  useEffect(() => {
    const box = strip.current;
    const chip = box?.querySelector<HTMLElement>(`[data-help-anchor="${active}"]`);
    if (!box || !chip) return;
    const behavior: ScrollBehavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    const left = chip.offsetLeft, right = left + chip.offsetWidth;
    if (left < box.scrollLeft) box.scrollTo({ left: left - 12, behavior });
    else if (right > box.scrollLeft + box.clientWidth) box.scrollTo({ left: right - box.clientWidth + 12, behavior });
  }, [active]);

  const jump = (id: string) => {
    scrollTo(document.getElementById(id), "start");
    try { history.replaceState(null, "", `#${id}`); } catch {}
  };

  return (
    <div>
      <PageHeader title="Help" sub="How it works, in plain language: one section per page." />
      {/* one chip per section; on a desk the strip stays under the nav while the page scrolls */}
      <div className="bg-paper sm:sticky sm:top-[101px] sm:z-[5]">
        <nav aria-label="Sections" ref={strip} className="scroll-fade-paper relative mb-4 flex snap-x gap-2 overflow-x-auto pb-1">
          {SECTIONS.map((s) => {
            const id = slug(s.title);
            const lit = active === id;
            return (
              <a key={id} href={`#${id}`} data-help-anchor={id} aria-current={lit ? "location" : undefined}
                onClick={(e) => { e.preventDefault(); jump(id); }}
                className={`inline-flex min-h-[44px] shrink-0 snap-start items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-3 font-mono text-[12px] font-semibold uppercase tracking-wide transition-colors ${lit ? "border-ink bg-ink text-paper" : "border-rule bg-card text-inksoft hover:border-ink hover:text-ink active:bg-rulesoft/60"}`}>
                {s.icon && <span aria-hidden>{s.icon}</span>}<span><Caps words={s.title} /></span>
              </a>
            );
          })}
        </nav>
      </div>
      {SECTIONS.map((s) => (
        <section key={s.title} id={slug(s.title)} className="card card-pad mb-3 scroll-mt-[112px] sm:scroll-mt-[168px]">
          <h2 className="mb-1.5 font-display text-base font-bold uppercase">{s.icon ? `${s.icon} ` : ""}<Caps words={s.title} /></h2>
          {s.lines.map((l, i) => <p key={i} className="mb-1 text-[14px] leading-relaxed text-ink">{l}</p>)}
        </section>
      ))}
    </div>
  );
}
