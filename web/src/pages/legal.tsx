import { REPO_URL } from "../landing/evidence";
import { C, type DocSection } from "./doc-page";

// Privacy and Terms. Every sentence is a fact read from the code (the files are named in the commit that wrote them);
// nothing here promises more than the server does. A change to what the server keeps must change these words too.

const ISSUES_URL = `${REPO_URL}/issues`;

export const PRIVACY_LEAD = "What this site and its server keep about you, for how long, and who else sees it. In short: no trackers, a Try it run deletes itself after 7 days, and a phone-mode number is erased when its run ends.";

export const PRIVACY_SECTIONS: readonly DocSection[] = [
  {
    id: "short",
    title: "The short version",
    body: (
      <ul>
        <li>No analytics, no ads, no trackers. Nothing is sold or shared for marketing.</li>
        <li>One cookie, and only when staff sign in. Visitors and Try it get none.</li>
        <li>A Try it run keeps its words and steps for 7 days, and anyone with its link can read them. Then it is deleted.</li>
        <li>In phone mode, when you call Covered, your number is never stored: only a keyed hash of it, for the daily limits, deleted with the run.</li>
        <li>Calls are not recorded. Covered stores the words, as text, not the audio.</li>
      </ul>
    ),
  },
  {
    id: "visiting",
    title: "When you visit",
    body: (
      <>
        <p>The pages, fonts and images all come from this site; no other site is asked for anything while you read. The demo video is the one exception: its player is fetched from youtube-nocookie.com, Google's privacy-enhanced YouTube player, and only when you press Watch demo.</p>
        <p>Your browser keeps a few small notes for this tab only, cleared when you close it (session storage, not cookies): a Try it run's private key, so the page can send your answers; whether you opened "Technical details"; and whether the page already reloaded once after a failed update.</p>
      </>
    ),
  },
  {
    id: "try-it",
    title: "A Try it run",
    body: (
      <>
        <p>A run keeps what happened in it: the steps, the times, and the words of each call as text, including everything you type or say as Minh. That is what the receipt shows. The receipt and the run's page need no password: anyone with the link can read them, so share the link only with people you mean to. Search engines are asked not to index them.</p>
        <p>Every run is deleted 7 days after it starts, within about an hour of that, along with all its words. Only that day's total spend estimate stays, with nothing that points to the run.</p>
        <p>To count runs per address (3 a day by default), the server keeps a keyed hash of your internet address with the run, never the address itself. It goes when the run goes. Wrong access codes are counted the same way and forgotten after 7 days.</p>
      </>
    ),
  },
  {
    id: "phone-mode",
    title: "Your number, in phone mode",
    body: (
      <ul>
        <li>When you call Covered, your number is never written down. A keyed hash of it stays with your run for 7 days, so the server can enforce 2 runs per number a day and count wrong access codes, and is deleted with the run. Your run has a receipt, which includes the words of your call. It opens with the six-digit code Covered reads out when the run finishes, and anyone with that code or the receipt's link can read it. Those words are kept as text for the same 7 days.</li>
        <li>When Covered calls you instead (outside the US and Canada), your number is kept only inside your run while it is live, and handed to Twilio to place that one call. Pages and the receipt show it masked, with no more than its last two digits. When the run ends, the number is overwritten, and the same keyed hash stays for 7 days.</li>
        <li>The server's log line for the call shows the number masked to its last four digits.</li>
        <li>If you say your number out loud on the call, those words are part of the run's text for its 7 days, like anything else you say.</li>
        <li>Covered never calls you back, sends no texts, leaves no message on your voicemail, and does not record the call.</li>
      </ul>
    ),
  },
  {
    id: "others",
    title: "Who else handles it",
    body: (
      <ul>
        <li><strong>Twilio</strong> places the calls and carries their audio. Speech becomes text through Deepgram (English) or Google (Vietnamese), and Covered's replies become a voice through ElevenLabs (English) or Google (Vietnamese), all through Twilio ConversationRelay.</li>
        <li><strong>Anthropic</strong> (Claude) receives the words of the conversation so far on each turn, to write Covered's next reply.</li>
        <li><strong>The servers:</strong> the full site runs on one rented server; a copy of these pages, without Try it, is served by Vercel, which keeps its own request logs.</li>
        <li><strong>YouTube</strong>, only if you open the demo video.</li>
      </ul>
    ),
  },
  {
    id: "logs",
    title: "Server logs",
    body: (
      <p>Like most web servers, Covered's server logs each request: the page or address asked for, and the internet address it came from. That includes a run's or a receipt's link when you open one. Logs never hold a full phone number, an access code or a staff invite link. They stay on that server, readable only by the team, and there is no automatic schedule for deleting them yet.</p>
    ),
  },
  {
    id: "staff",
    title: "Staff sign-in",
    body: (
      <p>Agency staff sign in with a passkey, joining by an invite link that expires after a day. Covered keeps their name, their role and their passkey's public key; no email, no phone number, no password. Signing in sets one cookie, <C>__Host-covered_staff</C>, which lasts up to 7 days (12 hours unused) and is cleared when they sign out.</p>
    ),
  },
  {
    id: "questions",
    title: "Questions",
    body: (
      <p>Open <a href={ISSUES_URL}>an issue on GitHub</a>. Issues are public, so please don't put a phone number or a run's link in one.</p>
    ),
  },
];

export const TERMS_LEAD = "Covered is a hackathon entry, offered free and as is, so people can see and try how it works. Using this site means you accept these terms.";

export const TERMS_SECTIONS: readonly DocSection[] = [
  {
    id: "what-this-is",
    title: "What this site is",
    body: (
      <>
        <p>Covered is an entry in the Twilio Voice AI Hackathon, run on one server. It has no customers yet. It is a working demonstration, not a service with a contract, uptime or support behind it.</p>
        <p>The run on the home page is simulated: the caregivers follow a script, the clients and shifts are made up, and no phone rang. The two real calls shown separately were made to the team's own phones.</p>
      </>
    ),
  },
  {
    id: "try-it",
    title: "Using Try it",
    body: (
      <ul>
        <li>Call Covered only from a phone that is yours, and let it call only a phone that is yours: you confirm that with a tick before Covered dials. The access code is given out by the team for that purpose.</li>
        <li>Do not type anyone's private details (health, addresses, numbers) into a run. Runs are demonstrations, and a receipt can be opened by anyone you share its link with.</li>
        <li>The limits on runs (per address, per number and per day) keep the bill bounded. Please don't try to get around them.</li>
        <li>Covered is an AI and can misunderstand. Nothing it says in a demo books real work or reaches a real client.</li>
      </ul>
    ),
  },
  {
    id: "not-for",
    title: "What it is not for",
    body: (
      <p>Covered is not a medical service and not an emergency line. Do not use it to reach help for anyone in danger; call your local emergency number.</p>
    ),
  },
  {
    id: "code",
    title: "The code",
    body: (
      <p>The source is on <a href={REPO_URL}>GitHub</a> under the MIT license: you may use, copy and change it, and it comes with no warranty. The fonts are under the SIL Open Font License, and the logos in "Built with" belong to their owners.</p>
    ),
  },
  {
    id: "no-warranty",
    title: "No warranty",
    body: (
      <p>The site and the code are provided as is, without any warranty. The team is not liable for any loss from using them, to the extent the law allows.</p>
    ),
  },
  {
    id: "changes",
    title: "Changes and questions",
    body: (
      <p>These terms change only with the code, and the date at the top says when they were last checked. Questions go to <a href={ISSUES_URL}>an issue on GitHub</a>.</p>
    ),
  },
];
