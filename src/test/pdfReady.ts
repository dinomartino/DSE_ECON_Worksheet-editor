/**
 * Import this in a test file that reads a PDF. The app loads pdf.js on the first PDF it
 * reads; in a test that puts 3.5 MB of modules (the library, then the worker it runs in this
 * process) inside the first test's time limit: 3 to 6 s of loading for 50 ms of reading on
 * a cold disk (k-1040). A file's imports are not timed, so the limit is left for the reading.
 */
import '@/import/pdfjs';
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
