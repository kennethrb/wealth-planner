# pdf.js 3.11.174 (bundled)

The PDF reader used by Import a statement (statementImport.js), copied
unchanged from the npm package `pdfjs-dist@3.11.174` (`build/pdf.min.js`
and `build/pdf.worker.min.js`). Apache 2.0, see LICENSE.

It ships with the app so a statement is read entirely on the phone,
with nothing loaded from another site, and works offline (sw.js keeps
these two files on the phone).

To update: `npm pack pdfjs-dist@<version>`, copy the same two files
here (the two file names stay the same).
