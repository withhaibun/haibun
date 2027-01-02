
Feature: Upload-verify

Scenario: Upload a file, then download it and verify it's the same file

Backgrounds: int/web-server, int/upload-form
    visitors without an identity can read "unrestricted"
    serve files at "/static" from "files/upload"
    webserver is listening for "upload-verify"
    start the "upload" route at "/upload"
    start the "download" route at "/download"

    go to the form webpage
    upload file "files/picture.jpg" using upload chooser
    click "Upload"

    see "Uploaded file"
    expect a download
    click "Uploaded file" by text
    create directory at "tmp"
    list files from "tmp"
    receive download as "tmp/test-downloaded.jpg"
    "files/picture.jpg" has the contents of "tmp/test-downloaded.jpg"
    at least 1, list files from "tmp"
