import { v4 as uuidv4 } from "uuid";

const CIRCLE_SVG = `
  <svg viewBox="0 0 2 2" xmlns="http://www.w3.org/2000/svg">
    <circle cx="1" cy="1" r="1" />
  </svg>
`;

const MEDIA_MANAGER_URL = Cypress.env("MEDIA_MANAGER_URL");

const getUploadFixture = () => ({
  contents: Cypress.Buffer.from(CIRCLE_SVG),
  fileName: `cypress_upload_test_${uuidv4()}.svg`,
  mimeType: "image/svg+xml",
  lastModified: Date.now(),
});

// Uploads a fresh fixture to All Media and opens its file modal, returning
// the uploaded file for the calling test.
const uploadAndOpenFile = () => {
  // All Media lists every file on the instance through a virtualized grid;
  // sorting newest-first keeps our freshly uploaded file within the
  // initially rendered rows regardless of how many other files exist.
  cy.waitOn("**/bins", () => {
    cy.visit("/media?sort=dateadded");
  });

  cy.intercept("POST", "**/upload/**").as("upload");
  cy.get("input[type=file]")
    .first()
    .selectFile(getUploadFixture(), { force: true });

  return cy.wait("@upload", { timeout: 30_000 }).then(({ response }) => {
    expect(response.statusCode).to.eq(201);
    const file = response.body.data[0];

    // Deep-link straight to the file modal rather than closing the upload
    // modal and clicking the tile in the virtualized grid, which races the
    // grid's refetch/re-render. `sort` keeps the file in the grid behind the
    // modal for tests that need it after closing.
    cy.visit(`/media?sort=dateadded&fileId=${file.id}`);
    cy.getBySelector("file-modal-settings-btn", { timeout: 20_000 }).should(
      "be.visible"
    );

    // Cypress forbids returning a plain value from a callback that queued cy
    // commands, so yield the file through the command chain instead.
    return cy.wrap(file);
  });
};

describe("Media Files", () => {
  describe("file actions", () => {
    let fileId;

    beforeEach(() => {
      uploadAndOpenFile().then((file) => {
        fileId = file.id;
      });
    });

    afterEach(() => {
      cy.deleteMediaFile(fileId);
    });

    it("renames the file", () => {
      const newFilename = `cypress-renamed-${uuidv4()}`;

      cy.getBySelector("file-modal-settings-btn").click();
      cy.getBySelector("file-modal-rename-menu-item").click();

      cy.getBySelector("rename-file-field")
        .find("input")
        .clear()
        .type(newFilename);

      cy.waitOn(`**/file/${fileId}`, () => {
        cy.getBySelector("rename-file-update-btn").click();
      });

      cy.contains(newFilename).should("exist");
    });

    it("updates the title", () => {
      const newTitle = `Cypress Test Title ${uuidv4()}`;

      // The title field is multiline, which renders a hidden `aria-hidden`
      // shadow textarea (for autosizing) alongside the real one — exclude it.
      cy.getBySelector("file-modal-title-field")
        .find("textarea:not([aria-hidden])")
        .clear()
        .type(newTitle);

      cy.getBySelector("file-modal-save-title-btn").click();

      cy.getBySelector("file-modal-title-field")
        .find("textarea:not([aria-hidden])")
        .should("have.value", newTitle);
    });

    describe("when the update request fails", () => {
      beforeEach(() => {
        cy.intercept("PATCH", `**/file/${fileId}`, {
          statusCode: 500,
          body: { message: "Simulated update failure" },
        }).as("failedUpdate");
      });

      it("shows an error toast and keeps the typed title when saving the title fails", () => {
        const newTitle = `Failing Title ${uuidv4()}`;

        cy.getBySelector("file-modal-title-field")
          .find("textarea:not([aria-hidden])")
          .clear()
          .type(newTitle);

        cy.getBySelector("file-modal-save-title-btn").click();
        cy.wait("@failedUpdate");

        cy.getBySelector("toast").should("contain", "Simulated update failure");
        cy.getBySelector("file-modal-title-field")
          .find("textarea:not([aria-hidden])")
          .should("have.value", newTitle);
      });

      it("keeps the rename dialog open with the typed name and shows an error toast", () => {
        const newFilename = `cypress-renamed-${uuidv4()}`;

        cy.getBySelector("file-modal-settings-btn").click();
        cy.getBySelector("file-modal-rename-menu-item").click();

        cy.getBySelector("rename-file-field")
          .find("input")
          .clear()
          .type(newFilename);

        cy.getBySelector("rename-file-update-btn").click();
        cy.wait("@failedUpdate");

        cy.getBySelector("toast").should("contain", "Simulated update failure");
        cy.getBySelector("rename-file-field").should("exist");
        cy.getBySelector("rename-file-field")
          .find("input")
          .should("have.value", newFilename);
      });
    });

    it("copies the file URL", () => {
      cy.getBySelector("file-url-field")
        .find("input")
        .invoke("val")
        .then((fileUrl) => {
          cy.getBySelector("copy-file-url-btn").click();
          cy.assertClipboardValue(fileUrl);
        });
    });

    it("copies the file ZUID", () => {
      cy.getBySelector("copy-zuid-btn").click();
      cy.assertClipboardValue(fileId);
    });

    describe("drags the file onto a sidebar folder", () => {
      let folderId;

      afterEach(() => {
        if (!folderId) return;
        cy.apiRequest({
          method: "DELETE",
          url: `${MEDIA_MANAGER_URL}/group/${folderId}`,
        });
      });

      it("moves the file into the dropped folder", () => {
        cy.getBySelector("file-modal-close-btn").click();

        // Create the target folder through the UI (not a raw apiRequest) so
        // the createGroup RTK Query mutation fires and invalidates the
        // sidebar's cached folder list — a folder created via a bare HTTP
        // call never shows up in the sidebar's tree.
        const folderName = `cypress_drag_folder_${uuidv4()}`;

        cy.getBySelector("createNewMediaFolder").click();
        cy.getBySelector("new-folder-name-field")
          .find("input")
          .clear()
          .type(folderName);

        cy.intercept("POST", "**/group").as("createGroup");
        cy.getBySelector("new-folder-create-btn")
          .should("not.be.disabled")
          .click();

        cy.wait("@createGroup").then(({ response }) => {
          folderId = response.body.data[0].id;

          const dataTransfer = new DataTransfer();

          cy.getBySelector(fileId)
            .should("be.visible")
            .trigger("dragstart", { dataTransfer });

          cy.getBySelector(folderId, { timeout: 15_000 }).trigger("drop", {
            dataTransfer,
          });

          cy.getBySelector(folderId).click();
          cy.getBySelector(fileId).should("exist");
        });
      });
    });

    it("deletes the file", () => {
      cy.getBySelector("file-modal-delete-btn").click();
      cy.getBySelector("delete-file-confirm-btn").click();

      cy.getBySelector(fileId).should("not.exist");
    });
  });

  describe("missing file", () => {
    it("shows the 404 state", () => {
      cy.visit("/media?fileId=bogus");

      cy.getBySelector("media-not-found-state").within(() => {
        cy.contains("File Not Found").should("exist");
      });
    });
  });
});
