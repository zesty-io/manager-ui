describe("Release", () => {
  it("shows an error when the release name is empty", () => {
    cy.visit("/release/create");
    cy.getBySelector("release-name").should("exist");

    cy.getBySelector("release-createBtn").click();

    cy.getBySelector("release-name-error")
      .should("be.visible")
      .and("have.text", "Missing required release name");
  });

  it("shows the API error when creating the release fails", () => {
    const apiError = "Release name already exists";
    cy.intercept("POST", "/v1/releases", {
      statusCode: 400,
      body: { error: apiError },
    }).as("createRelease");

    cy.visit("/release/create");
    cy.getBySelector("release-name").type("Release name");
    cy.getBySelector("release-createBtn").click();
    cy.wait("@createRelease");

    cy.getBySelector("release-name-error")
      .should("be.visible")
      .and("have.text", apiError);
  });

  it("create release", () => {
    cy.visit("/release/create");
    // Releases may load from IndexedDB cache — wait for UI instead of network
    cy.get("[data-cy=release-name]").should("exist");

    const timestamp = Date.now();
    const title = `Title - ${timestamp}`;
    const desc = `Description - ${timestamp}`;

    cy.get("[data-cy=release-name]").type(title);
    cy.get("[data-cy=release-desc]").type(desc);

    cy.intercept("POST", "/v1/releases").as("createRelease");
    cy.get("[data-cy=release-createBtn]").click();
    cy.wait("@createRelease");

    cy.contains(`Created Release: ${title}`).should("exist");

    // URL should have redirected to release ZUID
    cy.url().should("include", "/release/27-");
  });

  // it("update release")

  // it("delete release")

  it("publish release", () => {});
});
