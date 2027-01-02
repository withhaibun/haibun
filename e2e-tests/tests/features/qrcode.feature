Scenario: Generate and clear a QR code
  Backgrounds: int/web-server, int/qrcode

  This will serve the local qrcode static files and exercise the UI.

  visitors without an identity can read "unrestricted"
  serve files at "/static" from "files/qrcode"
  start the "qrcanvas" route at "/qrcanvas.js"
  webserver is listening for "qrcode"
  
  go to the qrcode URI webpage
  see "QR Code Generator"

  The page holds no canvas until it draws a code.
  variable QR code.count is "0"

  click "Draw QR Code"

  not that canvas "canvas" is empty

  click "Clear QR Code"

  variable QR code.count is "0"

  enter "hmm hmm" into label

  click "Draw QR Code"

  not that canvas "canvas" is empty
  