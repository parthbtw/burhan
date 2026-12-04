# Open government data used by Burhan

Retrieved on 2026-11-10 (task T1.10). Each dataset has its own card with portal, publisher, URL, coverage, licence, and use.

| Dataset | Publisher | Card |
|---|---|---|
| Fujairah population statistics 2024 | Fujairah Statistics Center | data/open-data/fujairah-population-2024/README.md |
| UAE mobile subscriptions per 100 inhabitants, 2011 to 2025 | TDRA, through Bayanat | data/open-data/uae-mobile-subscriptions-per-100/README.md |

Derived figure shown in Command: about 804,700 mobile subscriptions in Fujairah (314,829 residents x 2.556 subscriptions per person). It assumes the national subscription rate applies to Fujairah.

What we tried and could not use:

- Bayanat file links (bayanat.ae/File/Get/...) return the portal's 404 page to a plain HTTP client; the data preview on the dataset page works and gives the full table.
- The Fujairah Police open data page (fujairahpolice.gov.ae/Pages/OpenData_Files_View.aspx) timed out from our network on 2026-11-10.
- The Bayanat catalogue had no dataset on fraud, cybercrime, or scam complaints (searches for "fraud" and "cyber" returned nothing), so the impact estimate uses population and phone reach instead.
