const ROWS = ["Row one", "Row two", "Row three"];
const CSV = `title\n${ROWS.join("\n")}\n`;

describe("Content CSV Import", () => {
  let modelZUID;

  before(() => {
    cy.task("seed:content", "fixtures/csv-import.json").then(({ model }) => {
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
    const created = new Set();
    // Stubbed so the run creates no real items on the shared instance. A
    // repeat of a row is rejected, as the API rejects a path part in use.
    cy.intercept("POST", "**/content/models/*/items", (req) => {
      posts += 1;
      const title = req.body?.data?.title;
      if (created.has(title)) {
        req.reply({ statusCode: 400, body: { error: "already in use" } });
        return;
      }
      created.add(title);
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
    cy.contains(ROWS[0]).should("exist");

    cy.getBySelector("csv-import-create-items").should("be.enabled").dblclick();

    // Once the import completes the table lists failed rows only, so every
    // row leaves it when none failed.
    ROWS.forEach((row) => {
      cy.contains(row).should("not.exist");
    });
    cy.contains(/Errors? \d+/).should("not.exist");
    cy.wrap(null).then(() => {
      expect(posts).to.equal(ROWS.length);
    });
  });
});
