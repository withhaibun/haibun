
Feature: Visited Pages Tracking

Scenario: All visited pages start with allowed prefix

    This scenario checks that every page the browser visits matches an allowed URL pattern.
    
    Backgrounds: int/web-server
    visitors without an identity can read "unrestricted"
    serve files at "/static" from "files/visited-pages"
    webserver is listening for "visited-pages"
    
    given Allowed patterns as "{Web Server}/static/*"
    
    given page 1 as "{Web Server}/static/page1.html"
    go to the page 1 webpage
    see "Page 1"
    click "Go to Page 2"
    page has settled
    see "Page 2"
    click "Go to Page 3"
    page has settled
    see "Page 3"
    
    every page in visited pages is some pattern in Allowed patterns is matches {page} with {pattern}
    
    A second check verifies that the browser didn't visit a page on external.com.
    
    given External patterns as "https://external.com/*"
    
    not that some page in visited pages is some pattern in External patterns is matches {page} with {pattern}

