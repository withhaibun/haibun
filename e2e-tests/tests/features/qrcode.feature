Scenario: Generate and clear a QR code
  Backgrounds: int/web-server, int/qrcode

  This will serve the local qrcode static files and exercise the UI.

  serve files at "/static" from "qrcode"
  start the "qrcanvas" route at "/qrcanvas.js"
  webserver is listening for "qrcode"
  
  go to the qrcode URI webpage
  see "QR Code Generator"

  canvas "canvas" is empty

  click "Draw QR Code"

  not that canvas "canvas" is empty

  click "Clear QR Code"

  canvas "canvas" is empty

  enter "hmm hmm" into label

  click "Draw QR Code"

  not that canvas "canvas" is empty
  