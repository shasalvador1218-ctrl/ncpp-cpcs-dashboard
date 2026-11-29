# Regional self-check validation
- [x] Reset derived document data on replacement and selection changes, including pending reads.
- [x] Gate completeness processing on explicit region alignment and show the requested alert.
- [x] Add Clear beside Back and verify all entries and file data reset.
- [x] Extract PDF, DOCX and TXT text locally and check explicit regional alignment.
- [x] Lock selected region, quarter and year with individual reset controls.
- [x] Block PDFs over 10 MB and show the size warning in results.
- [x] Omit unauthenticated email; constrain scrolling and preserve transmittal notice.
- [x] Update tests and verify the upload/reset/dismissal flow on desktop and mobile.

# PDF extraction and OCR alignment
- [x] Extract every PDF page and OCR short/image-only pages locally, with cancellation and progress.
- [x] Match NCR aliases and display matched evidence without weakening conflicting-region checks.
- [x] Verify extraction rules and the live PDF upload flow.

# Clear button state handling
- [x] Make Clear one atomic reset: dropdowns, file input and reference, and every result block.
- [x] Return Self-Check Results to "Awaiting document scan... Select fields and upload a file to run completeness check."
- [x] Unlock every greyed-out option after Clear without separate Change clicks.
- [x] Verify the reset live in the running app.

# Mobile results navigation
- [x] Keep Clear returning gently to the form top and resetting all entries.
- [x] Show a mobile-only results jump after completion or validation alerts.
- [x] Collapse extracted evidence and verify mobile navigation and reset.

# CSOP document content classification
- [x] Classify extracted report text for CSOP terminology and matrix headers.
- [x] Flag non-CSOP uploads with the required alert, status breakdown, and blocked completeness.
- [x] Mark verified CSOP reports and proceed to region and quarter validation.
