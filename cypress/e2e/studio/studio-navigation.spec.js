import { API_ENDPOINTS } from "../../support/api";

// The template and item / variant dropdowns in the Studio header (#4503).
describe("Studio Navigation", () => {
  let pageset = null;
  let pages = [];
  let block = null;
  let variants = [];
  let emptyModel = null;
  let singlePage = null;
  let singlePageItem = null;

  const pathOf = (item) => `/${item.web.pathPart}/`;
  const optionsInOrder = (prefix) =>
    cy
      .get(`[data-cy^="${prefix}-"]`)
      .then(($options) =>
        Cypress._.map($options, (option) =>
          option.getAttribute("data-cy").replace(`${prefix}-`, "")
        )
      );

  const pickTemplate = (model) => {
    cy.getBySelector("StudioTemplateSelectInput").clear().type(model.label);
    cy.getBySelector(`StudioTemplateOption-${model.ZUID}`).click();
  };

  // When each seeded item was "last saved" (`web.createdAt`), by fixture
  // index. Expected order, last saved first: pages 1, 2, 0, then 3 (no date);
  // variants 1, 0. Seeding saves them all within seconds, so the stub sets
  // the dates and returns the list oldest first, undated first.
  const SAVED_AT = {
    pages: [
      "2026-01-01T00:00:00Z",
      "2026-03-01T00:00:00Z",
      "2026-02-01T00:00:00Z",
      null,
    ],
    variants: ["2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"],
  };

  const stubSavedAt = (model, items, savedAt) => {
    const savedAtByZUID = Object.fromEntries(
      items.map((item, index) => [item.meta.ZUID, savedAt[index]])
    );
    const time = (item) =>
      item.web.createdAt ? Date.parse(item.web.createdAt) : -Infinity;
    const route = {
      method: "GET",
      pathname: `/v1/content/models/${model.ZUID}/items`,
    };
    cy.intercept(route, (req) => {
      // A 304 carries no body to rewrite.
      delete req.headers["if-none-match"];
      req.continue((res) => {
        if (!Array.isArray(res.body?.data)) return;
        res.body.data = res.body.data
          .map((item) =>
            item.meta.ZUID in savedAtByZUID
              ? {
                  ...item,
                  web: {
                    ...item.web,
                    createdAt: savedAtByZUID[item.meta.ZUID],
                  },
                }
              : item
          )
          .sort((a, b) => time(a) - time(b));
      });
    });
  };

  const seed = (fixture) => cy.task("seed:content", `fixtures/${fixture}`);

  before(() => {
    seed("studio-navigation-pageset.json").then(({ model, items }) => {
      pageset = model;
      pages = items;
    });
    seed("studio-navigation-block.json").then(({ model, items }) => {
      block = model;
      variants = items;
    });
    seed("studio-navigation-empty.json").then(({ model }) => {
      emptyModel = model;
    });
    seed("studio-navigation-single.json").then(({ model, items }) => {
      singlePage = model;
      [singlePageItem] = items;
    });
  });

  after(() => {
    [pageset, block, emptyModel, singlePage]
      .filter(Boolean)
      .forEach((model) => cy.deleteModel(model.ZUID));
  });

  beforeEach(() => {
    // Staff keep the mode toggle, which block previews must disable.
    cy.stubStaffUser();
    stubSavedAt(pageset, pages, SAVED_AT.pages);
    stubSavedAt(block, variants, SAVED_AT.variants);
    cy.waitOn("/v1/content/models**", () => {
      cy.visitStudio(pathOf(pages[0]));
    });
    // Wait for the page to resolve: until it does the template dropdown is
    // empty, and its value arriving mid-type resets what a test typed.
    cy.getBySelector("StudioResourceSelectInput", { timeout: 30000 }).should(
      "have.value",
      pages[0].web.metaTitle
    );
  });

  it("opens the template select as a search over pages in content nav order, then blocks", () => {
    // The nav puts the multi-page model before the single-page one, the
    // reverse of any order by model type.
    cy.intercept("GET", "**/v1/env/nav", {
      body: {
        data: [
          {
            ZUID: pageset.ZUID,
            label: pageset.label,
            type: "pageset",
            contentModelZUID: pageset.ZUID,
            sort: 0,
          },
          {
            ZUID: singlePageItem.meta.ZUID,
            label: singlePage.label,
            type: "item",
            contentModelZUID: singlePage.ZUID,
            sort: 1,
          },
        ],
      },
    }).as("contentNav");
    cy.reload();
    cy.wait("@contentNav");
    cy.getBySelector("StudioResourceSelectInput", { timeout: 30000 }).should(
      "have.value",
      pages[0].web.metaTitle
    );

    cy.getBySelector("StudioTemplateSelectInput").click();
    cy.getBySelector("StudioTemplateSelectInput")
      .should("have.value", "")
      .and("have.attr", "placeholder", "Search pages");
    // No group headers: every row of the list is an option.
    cy.get('[role="listbox"]')
      .children()
      .each(($row) => {
        expect($row.attr("data-cy")).to.match(/^StudioTemplateOption-/);
      });

    cy.getBySelector("StudioTemplateSelectInput").type("Studio Navigation");
    optionsInOrder("StudioTemplateOption").then((zuids) => {
      const multiPage = zuids.indexOf(pageset.ZUID);
      const single = zuids.indexOf(singlePage.ZUID);
      expect(multiPage, "multi-page model listed").to.be.at.least(0);
      expect(
        single,
        "single-page after multi-page (nav order)"
      ).to.be.greaterThan(multiPage);
      expect(zuids.indexOf(block.ZUID), "block after pages").to.be.greaterThan(
        single
      );
    });
  });

  it("lists single-page, multi-page and block models but not datasets", () => {
    cy.getBySelector("StudioTemplateSelectInput").clear().type(pageset.label);
    cy.getBySelector(`StudioTemplateOption-${pageset.ZUID}`).should("exist");

    cy.getBySelector("StudioTemplateSelectInput").clear().type(block.label);
    cy.getBySelector(`StudioTemplateOption-${block.ZUID}`).should("exist");

    cy.apiRequest({ url: `${API_ENDPOINTS.devInstance}/content/models` }).then(
      ({ data: models }) => {
        const dataset = models.find((model) => model.type === "dataset");
        expect(dataset, "a dataset model on the instance").to.exist;
        cy.getBySelector("StudioTemplateSelectInput")
          .clear()
          .type(dataset.label);
        cy.getBySelector(`StudioTemplateOption-${dataset.ZUID}`).should(
          "not.exist"
        );
      }
    );
  });

  it("shows the rendered page's model and item after a ?path= load", () => {
    cy.getBySelector("StudioTemplateSelectInput", { timeout: 30000 }).should(
      "have.value",
      pageset.label
    );
    cy.getBySelector("StudioResourceSelectInput").should(
      "have.value",
      pages[0].web.metaTitle
    );
  });

  it("renders a multi-page model's last saved item", () => {
    // Start from the block, so choosing the multi-page model is a real switch.
    pickTemplate(block);
    cy.location("search").should("include", `block=${block.ZUID}`);

    pickTemplate(pageset);
    // pages[1] was saved last.
    cy.location("search").should("eq", `?path=${pathOf(pages[1])}`);
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `${pathOf(pages[1])}?studio=bridge`);
    cy.getBySelector("StudioResourceSelectInput", { timeout: 30000 }).should(
      "have.value",
      pages[1].web.metaTitle
    );
  });

  it("lists a multi-page model's items last saved first and filters them", () => {
    cy.getBySelector("StudioResourceSelectInput").click();
    // pages[3] has no saved date, so it comes last.
    optionsInOrder("StudioResourceOption").should("deep.equal", [
      pages[1].meta.ZUID,
      pages[2].meta.ZUID,
      pages[0].meta.ZUID,
      pages[3].meta.ZUID,
    ]);

    cy.getBySelector("StudioResourceSelectInput").clear().type("Nav Charlie");
    optionsInOrder("StudioResourceOption").should("deep.equal", [
      pages[2].meta.ZUID,
    ]);
    cy.getBySelector(`StudioResourceOption-${pages[2].meta.ZUID}`).click();

    cy.location("search").should("eq", `?path=${pathOf(pages[2])}`);
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `${pathOf(pages[2])}?studio=bridge`);
  });

  it("shows each page's path under its title and matches it on type-ahead", () => {
    cy.getBySelector("StudioResourceSelectInput").click();
    cy.getBySelector(`StudioResourceOptionPath-${pages[1].meta.ZUID}`).should(
      "have.text",
      pathOf(pages[1])
    );

    // A path fragment no title contains ("Nav Charlie" has a space).
    cy.getBySelector("StudioResourceSelectInput").clear().type("nav-charlie");
    optionsInOrder("StudioResourceOption").should("deep.equal", [
      pages[2].meta.ZUID,
    ]);
  });

  it("renders a single-page model's item", () => {
    pickTemplate(singlePage);

    cy.location("search").should("eq", `?path=${pathOf(singlePageItem)}`);
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `${pathOf(singlePageItem)}?studio=bridge`);
    cy.getBySelector("StudioTemplateSelectInput", { timeout: 30000 }).should(
      "have.value",
      singlePage.label
    );
    cy.getBySelector("StudioResourceSelect").should("not.exist");
  });

  it("loads a block variant straight from its URL", () => {
    cy.visit(`/studio?block=${block.ZUID}&variant=${variants[0].meta.ZUID}`);

    cy.getBySelector("StudioPreviewFrame", { timeout: 30000 })
      .should("have.attr", "src")
      .and(
        "include",
        `/-/block/${block.name}.html?variant=${variants[0].meta.ZUID}`
      );
    cy.getBySelector("StudioEmptyPanel").should("exist");
    cy.getBySelector("StudioTemplateSelectInput").should(
      "have.value",
      block.label
    );
    cy.getBySelector("StudioResourceSelectInput").should(
      "have.value",
      variants[0].web.metaTitle
    );

    cy.visit(`/studio?block=${block.ZUID}&variant=7-0000000000-000000`);
    cy.getBySelector("StudioBlockNotFound", { timeout: 30000 }).should(
      "be.visible"
    );
    cy.getBySelector("StudioPreviewFrame").should(
      "have.attr",
      "src",
      "about:blank"
    );
  });

  it("renders a block's first variant preview-only and switches variants", () => {
    pickTemplate(block);

    // variants[1] was saved last.
    cy.location("search").should(
      "eq",
      `?block=${block.ZUID}&variant=${variants[1].meta.ZUID}`
    );
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and(
        "include",
        `/-/block/${block.name}.html?variant=${variants[1].meta.ZUID}`
      )
      .and("not.include", "studio=bridge");
    cy.getBySelector("StudioEmptyPanel").should("exist");
    cy.getBySelector("StudioSidePanel").should("not.exist");
    cy.getBySelector("StudioModeToggleOption-content").should("be.disabled");

    cy.getBySelector("StudioResourceSelectInput").should(
      "have.value",
      variants[1].web.metaTitle
    );
    cy.getBySelector("StudioResourceSelectInput").click();
    optionsInOrder("StudioResourceOption").should("deep.equal", [
      variants[1].meta.ZUID,
      variants[0].meta.ZUID,
    ]);
    cy.getBySelector(`StudioResourceOption-${variants[0].meta.ZUID}`).click();

    cy.location("search").should(
      "eq",
      `?block=${block.ZUID}&variant=${variants[0].meta.ZUID}`
    );
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `variant=${variants[0].meta.ZUID}`);

    // Back to a page: the path resolves again and editing returns.
    pickTemplate(pageset);
    cy.location("search").should("eq", `?path=${pathOf(pages[1])}`);
    cy.getBySelector("StudioSidePanel").should("exist");
  });

  it("asks about unsaved edits before switching, and stays on Cancel", () => {
    cy.window().then((win) => {
      win.zestyStore.dispatch({
        type: "MARK_ITEM_DIRTY",
        itemZUID: pages[0].meta.ZUID,
      });
    });
    cy.get('[data-cy$="SaveBar"]').should("exist");

    pickTemplate(block);
    cy.getBySelector("PendingEditsModal").should("exist");
    cy.getBySelector("PendingEditsModalCancel").click();
    cy.getBySelector("PendingEditsModal").should("not.exist");
    cy.location("search").should("eq", `?path=${pathOf(pages[0])}`);
    cy.getBySelector("StudioTemplateSelectInput").should(
      "have.value",
      pageset.label
    );

    pickTemplate(block);
    cy.getBySelector("PendingEditsModalDiscard").click();
    cy.location("search").should("include", `block=${block.ZUID}`);
  });

  it("keeps the picked item in the canvas after Don't Save", () => {
    cy.window().then((win) => {
      win.zestyStore.dispatch({
        type: "MARK_ITEM_DIRTY",
        itemZUID: pages[0].meta.ZUID,
      });
    });
    cy.get('[data-cy$="SaveBar"]').should("exist");

    cy.getBySelector("StudioResourceSelectInput").clear().type("Nav Charlie");
    cy.getBySelector(`StudioResourceOption-${pages[2].meta.ZUID}`).click();
    cy.getBySelector("PendingEditsModalDiscard").click();
    cy.location("search").should("eq", `?path=${pathOf(pages[2])}`);

    // The discard reloads the canvas after a delay, under the refresh
    // overlay. Once the overlay is gone, that reload has run.
    cy.getBySelector("StudioPreviewRefreshOverlay").should(
      "have.css",
      "pointer-events",
      "auto"
    );
    cy.getBySelector("StudioPreviewRefreshOverlay", { timeout: 30000 }).should(
      "have.css",
      "pointer-events",
      "none"
    );
    cy.getBySelector("StudioPreviewFrame")
      .should("have.attr", "src")
      .and("include", `${pathOf(pages[2])}?studio=bridge`);
  });

  it("leaves a stale ?model= for a model that has items", () => {
    cy.visit(`/studio?model=${pageset.ZUID}`);

    // pages[1] was saved last.
    cy.location("search", { timeout: 30000 }).should(
      "eq",
      `?path=${pathOf(pages[1])}`
    );
    cy.getBySelector("StudioNavigationEmpty").should("not.exist");
    cy.getBySelector("StudioResourceSelectInput", { timeout: 30000 }).should(
      "have.value",
      pages[1].web.metaTitle
    );
  });

  it("leaves a stale ?model= for a block model for its last saved variant", () => {
    cy.visit(`/studio?model=${block.ZUID}`);

    // variants[1] was saved last.
    cy.location("search", { timeout: 30000 }).should(
      "eq",
      `?block=${block.ZUID}&variant=${variants[1].meta.ZUID}`
    );
    cy.getBySelector("StudioEmptyPanel").should("exist");
  });

  it("keeps a direct ?model= for a model with no items on the empty state", () => {
    cy.visit(`/studio?model=${emptyModel.ZUID}`);

    cy.getBySelector("StudioNavigationEmpty", { timeout: 30000 }).should(
      "be.visible"
    );
    cy.location("search").should("eq", `?model=${emptyModel.ZUID}`);
  });

  it("shows an empty state for a model with no items", () => {
    cy.intercept("**/content/models/undefined/**").as("undefinedModel");
    pickTemplate(emptyModel);

    cy.location("search").should("eq", `?model=${emptyModel.ZUID}`);
    cy.getBySelector("StudioNavigationEmpty").should("be.visible");
    cy.getBySelector("StudioTemplateSelectInput").should(
      "have.value",
      emptyModel.label
    );
    cy.getBySelector("StudioResourceSelectInput").should("be.disabled");
    // Nothing on the page asks for a model or item it does not have.
    cy.get("@undefinedModel.all").should("have.length", 0);
  });
});
