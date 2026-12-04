# Burhan demo facts (one source for designs, fixtures, and screens)

Everything here is simulated demo data. A fact shown in two places must be the
same value in both. Demo "now" in static designs: Tue 10 Nov 2026, 14:30 (Dubai time).

## Entity and official channels

- Government of Fujairah Finance Department. Slug: fujairah-finance. Arabic: دائرة المالية بحكومة الفجيرة.
  seal_adopted = true (simulated pilot).
- Official website: fujairah.ae (verified 9 Nov 2026, source fujairah.ae/en/pages/FrequentlyAskedQuestions.aspx).
- Sender ID: FujFinance (Demo placeholder). Hotline: Demo placeholder (not verified, show no number).
- Other Directory entities (website only, each with source and date, placeholders where unverified):
  Fujairah Government Portal, Ministry of Finance (mof.gov.ae), Federal Tax Authority (tax.gov.ae),
  TDRA (tdra.gov.ae), UAE Pass (uaepass.ae). Mark every non-website channel "Demo placeholder".

## Hero scenario: fee refund SMS campaign

- Fake SMS (English): "Fujairah Finance Dept: You have a pending fee refund of AED 350. Claim it within 24
  hours or it will be cancelled: https://fujairah-refund.com/claim"
- Fake SMS (Arabic): "دائرة المالية بالفجيرة: لديك استرداد رسوم معلق بقيمة 350 درهماً. طالب به خلال 24 ساعة
  وإلا سيتم إلغاؤه: https://fujairah-refund.com/claim"
- Warning signs, in order: sender claims the department but has no Burhan code (medium, seal_missing);
  "fee refund of AED 350" (medium, reward_lure); "within 24 hours" (medium, urgency); "it will be
  cancelled" (medium, threat_penalty); "fujairah-refund.com" (critical, lookalike_domain).
- Case BRH-2026-0107 "Fee refund SMS campaign". Severity critical. Status Verified. Owner Aisha (Analyst).
  Impersonates the Fujairah Finance Department. Reports: 40 before the live demo report, 41 after.
- Timeline on 10 Nov 2026: domain registered 8 Nov 03:12; certificate first seen 8 Nov 04:02;
  first live 08:14; first citizen report 08:31; case opened by clustering 08:33; verified by Aisha 14:05;
  takedowns sent 14:36; hosting provider received 14:39, action taken 14:45 (exposure stops at 06:31:05).
- Indicators: domains fujairah-refund.com (primary, confirmed fake), fujairah-fees.net and fujairahpay.com
  (siblings found by the investigation); spoofed sender ID FUJ-FINANCE; phones +971 50 555 0101 and
  +971 50 555 0102; IBAN AE00 0000 0000 0000 0000 001 (fails the checksum on purpose); server
  203.0.113.24; Domain Registrar (simulated); Hosting Provider (simulated).
- Graph edges: the 3 domains are hosted on 203.0.113.24; 203.0.113.24 belongs to Hosting Provider
  (simulated); the 3 domains are registered with Domain Registrar (simulated); fujairah-refund.com
  payment goes to the IBAN; the SMS was sent from the 2 phones with sender ID FUJ-FINANCE and links to
  fujairah-refund.com; a "41 citizen reports" node links to fujairah-refund.com.
- Investigation (replay, about 30 seconds, 10 steps): 1 rdap_lookup "Checking who registered
  fujairah-refund.com" (registered 2 days ago with Domain Registrar (simulated)); 2 dns_lookup "Finding
  where the site is hosted" (203.0.113.24); 3 ip_owner "Checking who runs the server" (Hosting Provider
  (simulated)); 4 cert_search "Looking for security certificates with similar names" (3 certificates);
  5 safe_fetch "Reading the page safely" (title "Fee Refund Portal"); 6 screenshot "Taking a screenshot
  for evidence" (watermarked SIMULATED SCAM EXAMPLE); 7 extract_entities "Looking for payment and login
  forms" (card number, CVV, one-time code; IBAN found); 8 registry_compare "Comparing with the Official
  Registry" (imitates fujairah.ae, combosquat); 9 find_related "Looking for sister sites" (fujairah-fees.net
  and fujairahpay.com on the same server); 10 submit_report. Suggestion: likely impersonation, 92%
  confidence. Recommended: remove site (hosting), suspend 3 domains (registrar), block sender and numbers
  (telecom), freeze account (bank).
- Evidence Pack EP-0107-v1, SHA-256 shown in mono (any fixed 64-hex value), custody events: created,
  viewed, exported, sent.
- Takedown requests for the case: Hosting Provider (simulated): remove site fujairah-refund.com, SLA 4 h;
  Domain Registrar (simulated): suspend 3 domains, SLA 24 h; Telecom Operator (simulated): block sender
  FUJ-FINANCE and 2 numbers, SLA 4 h; Bank (simulated): freeze account for the IBAN, SLA 24 h.
  Not on Burhan: Overseas Hosting Co. (simulated), used only for the P1 escalation example.
  Legal basis line, always: "Legal basis: to be confirmed by the Fujairah Finance Department legal team".

## Seals

- Genuine sealed SMS (closing moment): "Fujairah Finance Department: Your trade licence fee of AED 1,200
  is due on 30 Nov 2026. Pay only through fujairah.ae. Burhan code: 7K4Q-2M9X". Sender FujFinance.
  Result: Verified official, "Verified by Fujairah Finance Department".
- Copy attack: the hero scam text with "Burhan code: 7K4Q-2M9X" pasted on the end. Result: Suspicious,
  "Seal does not match. This is likely a scam."
- Expired code: 3H8D-5T2W (expired 2 Nov 2026). Unknown code: 9ZZZ-0000.
- Message with a government claim and no code: Suspicious, "Government messages carry a Burhan Seal.
  This one does not."

## People (fictional)

Aisha, Analyst, Fujairah Finance Department (initials AH). Legal reviewer (LR). Comms officer (CO).
Partners: Hosting Provider (simulated), Domain Registrar (simulated), Telecom Operator (simulated),
Bank (simulated). Citizen in the story: Fatima (never shown by name in the product).

## KPIs (assumed baselines, labelled "Assumed baseline for the demo. To be validated in the pilot.")

- Median time to identify: baseline 20.0 h, current 5.6 h, 72% lower (target 70%).
- Median exposure: baseline 24.8 h, current 11.4 h, 54% lower (target 50%).
- Open cases 3 (BRH-2026-0107 critical, BRH-2026-0105 high "Fake fines payment page", BRH-2026-0106
  medium "Sender ID spoofing test"). Pending takedowns 0 before sending, 4 after.
- 15 closed historical cases over the last 60 days; weekly medians fall from about 19 h to about 5 h.
- Partner acknowledgement median 22 min.

## Look-alike Watch

About 30 candidates for fujairah.ae. New today (after the demo trigger): fujairah-gov-pay.com, critical.
Status history of fujairah-refund.com: Unregistered, then Watch on 8 Nov 03:12 (registered), then Critical on
10 Nov 08:14 (website live, asks for card details; certificate first seen 8 Nov 04:02).
Examples: fujairah-refund.com (critical, combosquat, registered 8 Nov, live site); fujairah-fees.net
(warning, has mail setup); fujairahpay.com (warning); fujairah.com-portal.net (watch); fujirah.ae,
fujairrah.ae, gov-fujairah.com, fujairah-finance.net (unregistered, on the defensive list).

## Public warning

Draft for the case (bilingual). English title: "Fake fee refund messages". English body: "Messages
offering a fee refund from the Fujairah Finance Department are fake. Do not open the link or enter card
details. The department never asks for payment by SMS link. Check any message in Burhan."
Arabic title: "رسائل استرداد رسوم مزيفة". One older published warning: "Fake parking fine messages".

## Recovery checklist numbers

Show a phone number only with its source. Until T1.02 verifies them, label each "Demo placeholder":
police emergency 999; Dubai Police non-emergency 901; Abu Dhabi Police 8002626; Al Ameen 8004888.
The bank step never shows a number: "Call the number on the back of your card".

## Open data (Data sources screen; placeholders until T1.10 records real datasets)

Bayanat (bayanat.ae), Fujairah open data (fujairah.ae/en/Pages/fujairahdata.aspx), Fujairah Statistics
Center (fscfuj.gov.ae). Each row: dataset, publisher, last updated, retrieved, used for. Rows not yet
retrieved are labelled "Planned".
