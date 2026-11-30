// Uncaught exceptions are swallowed globally (support/e2e.js), so these
// assertions are on what renders, not on the error.
describe("Studio malformed path", () => {
  it("Falls back to the preview root when ?path= is malformed", () => {
    cy.visitStudio("%zz");

    // Guard: the malformed sequence must reach the app undecoded, or this
    // spec would pass without exercising the decode at all.
    cy.location("search").should("eq", "?path=%zz");

    cy.getBySelector("StudioHeader").should("exist");
    cy.contains("Oops, something went wrong").should("not.exist");
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .then((src) => {
        const url = new URL(src);
        expect(url.pathname).to.eq("/");
        expect(url.searchParams.get("studio")).to.eq("bridge");
      });
  });
});
