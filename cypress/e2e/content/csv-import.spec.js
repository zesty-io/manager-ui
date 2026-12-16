const ROWS = ["Row one", "Row two", "Row three"];
const CSV = `title\n${ROWS.join("\n")}\n`;

describe("Content CSV Import", () => {
  let modelZUID;

  before(() => {
    cy.task("seed:content", {
      path: "fixtures/csv-import.json",
      skipView: true,
    }).then(({ model }) => {
      modelZUID = model?.ZUID;
    });
  });

  after(() => {
    if (modelZUID) {
      cy.deleteModel(modelZUID);
    }
  });

  it("Creates each row once when Create Items is double-clicked", () => {
    let posts = 0;
    // Stubbed so the run creates no real items on the shared instance.
    cy.intercept("POST", "**/content/models/*/items", (req) => {
      posts += 1;
      req.reply({ statusCode: 201, body: { data: { ZUID: `stub-${posts}` } } });
    }).as("createItem");

    cy.visit(`/content/${modelZUID}/import`);

    cy.getBySelector("csv-import-file").selectFile(
      {
        contents: Cypress.Buffer.from(CSV),
        fileName: "items.csv",
        mimeType: "text/csv",
      },
      { force: true }
    );
    cy.getBySelector("csv-import-column-map-0").click();
    cy.getBySelector("csv-import-field-title").click();

    cy.getBySelector("csv-import-create-items").should("be.enabled").dblclick();

    cy.wait(Array(ROWS.length).fill("@createItem"));
    // A second run sends all its POSTs before the first run's are answered,
    // so any extra request has already been counted here.
    cy.wrap(null).should(() => {
      expect(posts).to.equal(ROWS.length);
    });
    cy.contains("Imported").should("exist");
    cy.contains(/Errors? \d+/).should("not.exist");
  });
});
