const SEARCH_TERM = `cypress ${Date.now()}`;

describe("Global Search: Search Bar", () => {
  beforeEach(() => {
    // Recent searches persist in localStorage (testIsolation is off), so they
    // accumulate across tests/runs — leaving multiple recent-keyword elements
    // that break single-element selectors. Start each test with none.
    cy.clearLocalStorage("zesty:globalSearch:recentSearches");
  });

  it("Saves user input search keywords", () => {
    cy.waitOn(
      "https://8-f48cf3a682-7fthvk.api.dev.zesty.io/v1/search/items*",
      () => {
        cy.visit("/search?q=cypress");
      }
    );

    // Search for the keyword
    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      // the field pre-fills with the ?q= param, so clear before typing to avoid
      // appending (e.g. "cypresscypress ...").
      .clear()
      .type(SEARCH_TERM)
      .type("{enter}");

    // Open the dropdown
    cy.get("button.MuiAutocomplete-clearIndicator").should("exist").click();
    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      .click();

    // Verify if keyword was saved
    cy.getBySelector("global-search-recent-keyword")
      .should("exist")
      .should("contain", SEARCH_TERM);
  });

  it("Removes saved search keywords", () => {
    cy.waitOn(
      "https://8-f48cf3a682-7fthvk.api.dev.zesty.io/v1/search/items*",
      () => {
        cy.visit("/search?q=cypress");
      }
    );

    // Search for the keyword
    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      // the field pre-fills with the ?q= param, so clear before typing to avoid
      // appending (e.g. "cypresscypress ...").
      .clear()
      .type(SEARCH_TERM)
      .type("{enter}");

    // Open the dropdown
    cy.get("button.MuiAutocomplete-clearIndicator").should("exist").click();
    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      .click();

    // Verify if keyword was saved
    cy.getBySelector("global-search-recent-keyword")
      .should("exist")
      .should("contain", SEARCH_TERM);

    cy.getBySelector("global-search-recent-keyword").should("exist");
    cy.getBySelector("global-search-recent-keyword").trigger("mouseover", {
      force: true,
    });
    cy.getBySelector("RemoveRecentSearchKeyword").click({ force: true });

    // Verify if keyword was removed
    cy.getBySelector("global-search-recent-keyword").should("not.exist");
  });

  it("Is able to navigate to search page when clicking a recent keyword", () => {
    cy.waitOn(
      "https://8-f48cf3a682-7fthvk.api.dev.zesty.io/v1/search/items*",
      () => {
        cy.visit("/search?q=cypress");
      }
    );

    // Add keyword to recent saved keywords
    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      // the field pre-fills with the ?q= param, so clear before typing to avoid
      // appending (e.g. "cypresscypress ...").
      .clear()
      .type(SEARCH_TERM)
      .type("{enter}");
    cy.get("button.MuiAutocomplete-clearIndicator").should("exist").click();
    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      .click();

    cy.getBySelector("global-search-recent-keyword").should("exist");
    cy.getBySelector("global-search-recent-keyword").click({ force: true });

    // Verify that user is navigated to search page with correct search param
    cy.location("pathname").should("equal", "/search");
    cy.location("search").should(
      "equal",
      `?q=${SEARCH_TERM.replaceAll(/\s/g, "+")}`
    );
  });

  it("shows the search accelerators when search bar is opened", () => {
    cy.waitOn(
      "https://8-f48cf3a682-7fthvk.api.dev.zesty.io/v1/search/items*",
      () => {
        cy.visit("/");
      }
    );

    // Activate the global search bar
    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      .click();

    // Verify that search accelerators are present
    cy.getBySelector("global-search-accelerators").should("exist");
  });

  it("Issues a single content search request for a multi-character term", () => {
    cy.visit("/");

    // scoped to the typed term so dashboard ZUID lookups are ignored
    cy.intercept("GET", "**/search/items*q=d*").as("searchItems");

    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      .click()
      // typed fast, so keystrokes land inside the debounce window
      .type("debounce", { delay: 20 });

    cy.wait("@searchItems").its("request.url").should("include", "q=debounce");

    // No partial-term (per-keystroke) request should have fired
    cy.get("@searchItems.all").should("have.length", 1);
  });

  it("Shows no toast while typing a ZUID character by character", () => {
    const ZUID = "10-90e3c487de-m62";

    // Spies, not stubs: requests hit the real API so contract changes surface
    cy.intercept("GET", "**/search/items*").as("zuidSearch");
    cy.intercept({
      method: "GET",
      pathname: "**/search/items",
      query: { q: ZUID },
    }).as("fullZuidSearch");

    cy.visit("/content");

    // Delay exceeds the search debounce so every partial ZUID is requested
    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("exist")
      .click()
      .type(ZUID, { delay: 400 });

    cy.getBySelector("global-search-textfield")
      .find("input")
      .should("have.value", ZUID);

    cy.wait("@fullZuidSearch");
    cy.get("@zuidSearch.all").should("have.length.greaterThan", 1);
    cy.getBySelector("toast").should("not.exist");
  });
});
