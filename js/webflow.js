
/*fx burger*/
document.addEventListener("DOMContentLoaded", function () {
  const burgerBtn = document.querySelector(".w-nav-button");
  const navMenu = document.querySelector(".w-nav-menu");

  if (burgerBtn && navMenu) {
    burgerBtn.addEventListener("click", function () {
      burgerBtn.classList.toggle("w--open");
      navMenu.classList.toggle("w--open");
    });
  }
});

/*fx paypal + apercu 3d*/
(function () {
  const FORMATS_PAR_DEFAUT = [
    { label: "Tirage standard lustré 20 × 30 cm ", prix: 25 },
    { label: "Tirage standard lustré 30 × 45 cm", prix: 50 },
    { label: "Tirage d'art sur papier Fine Art Matt Smooth Photo Rag -308g- 30 × 45 cm", prix: 60 },
    { label: "Tirage standard lustré 40 × 60 cm", prix: 80 },
  ];

  const CONFIG_PAR_PHOTO = {};
  const STORAGE_KEY = "charlotte_photo_cart";

  let cart = [];
  try {
    cart = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
  } catch (e) {
    console.warn("Panier localStorage illisible, réinitialisation :", e);
    cart = [];
  }

  let paypalRendered = false;
  let active3DCleanup = null;

  function round2(num) {
    return Number(Number(num || 0).toFixed(2));
  }

  function escapeAttr(str) {
    return String(str ?? "")  
      .replace(/&/g, "&")
      .replace(/"/g, '"')
      .replace(/</g, "<")
      .replace(/>/g, ">");
  }

  function extraireNomFichier(src) {
    if (!src) return "";
    const dernierSegment = src.split("/").pop().split("?")[0];
    return dernierSegment.replace(/\.[^/.]+$/, "");
  }

  function hasEligibleRequestItem() {
    return cart.some((item) => Boolean(item.allowSpecialRequest));
  }

  function getSpecialRequest() {
    if (!hasEligibleRequestItem()) return "";
    const el = document.getElementById("special-request-input");
    return el ? el.value.trim() : "";
  }

  function getDeliveryInfo() {
    const el = document.getElementById("delivery-info-input");
    return el ? el.value.trim() : "";
  }

  function buildCombinedCustomId(specialRequest, deliveryInfo) {
    const parts = [];
    if (specialRequest) parts.push(`Demande: ${specialRequest}`);
    if (deliveryInfo) parts.push(`Livraison: ${deliveryInfo}`);
    return parts.join(" | ").slice(0, 127);
  }

  function createGlossEnvironment(renderer) {
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x2a2926);

    const softBox = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 3),
      new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    );
    softBox.position.set(2.5, 2.5, 4);
    softBox.lookAt(0, 0, 0);
    envScene.add(softBox);

    const sideStrip = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 5),
      new THREE.MeshBasicMaterial({ color: 0xffe8c2, side: THREE.DoubleSide })
    );
    sideStrip.position.set(-3.5, 0.5, 3);
    sideStrip.lookAt(0, 0, 0);
    envScene.add(sideStrip);

    const envRT = pmremGenerator.fromScene(envScene, 0.04);
    pmremGenerator.dispose();
    return envRT.texture;
  }

function createPhotoRagTexture(isMat) {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");

    let seed = isMat ? 2026 : 9001;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    ctx.fillStyle = "rgb(128, 128, 128)";
    ctx.fillRect(0, 0, size, size);

    if (isMat) {
      const step = 2;
      for (let y = 0; y < size; y += step) {
        for (let x = 0; x < size; x += step) {
          const v = Math.max(0, Math.min(255, Math.round(128 + (rand() - 0.5) * 150)));
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, step, step);
        }
      }

      ctx.lineCap = "round";
      for (let i = 0; i < 2200; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const angle = rand() * Math.PI * 2;
        const len = 6 + rand() * 14;
        ctx.strokeStyle = rand() > 0.5
          ? "rgba(255, 255, 255, 0.42)"
          : "rgba(0, 0, 0, 0.45)";
        ctx.lineWidth = 1.2 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
        ctx.stroke();
      }
    } else {
      for (let i = 0; i < 400; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 1 + rand() * 2;
        const v = Math.round(128 + (rand() - 0.5) * 24);
        ctx.fillStyle = `rgba(${v},${v},${v},0.25)`;
        ctx.fillRect(x, y, r, r);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(isMat ? 5 : 3, isMat ? 5 : 3);
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  }

function getPaperStyleConfig(formatLabel) {
    const raw = String(formatLabel || "");
    const txt = raw
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim();

    const isExplicitGlossy =
      txt.includes("lustre") ||
      txt.includes("brillant") ||
      txt.includes("gloss");

    const isFineArt =
      !isExplicitGlossy &&
      (txt.includes("fine art") ||
        txt.includes("matt") ||
        txt.includes("rag") ||
        /\bmat\b/.test(txt));

    const isGlossy = isExplicitGlossy || !isFineArt;

    if (!isGlossy) {
      return {
        isMat: true,
        labelMode: "Fine Art Rag 308 g (grain coton mat, relief naturel)",
        roughness: 1.0,
        metalness: 0.0,
        clearcoat: 0.0,
        clearcoatRoughness: 1.0,
        envMapIntensity: 0.35,
        bumpScale: 0.1,
        backingColor: 0xf4efe6
      };
    }

    return {
      isMat: false,
      labelMode: "Lustré (reflets satinés-brillants, surface lisse)",
      roughness: 0.14,
      metalness: 0.04,
      clearcoat: 0.85,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.45,
      bumpScale: 0.0015,
      backingColor: 0xf7f7f5
    };
  }




















  function ensure3DModal() {
    let modal = document.getElementById("paper-3d-modal");
    if (modal) return modal;

    modal = document.createElement("div");
    modal.id = "paper-3d-modal";
    modal.style.cssText = [
      "position:fixed",
      "inset:0",
      "width:100vw",
      "height:100vh",
      "background:#121212",
      "z-index:9999",
      "display:none",
      "flex-direction:column",
      "margin:0",
      "padding:0"
    ].join(";");

    modal.innerHTML = `
      <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;padding:12px 20px;background:#f7f1de;color:#111;border-bottom:1px solid #d6cfb8;z-index:2;">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:14px;flex:1;min-width:240px;">
          <div id="paper-3d-title" style="font-weight:400;font-size:16px;"></div>
          <div style="display:flex;align-items:center;gap:8px;flex:1;min-width:220px;max-width:520px;">
            <label for="paper-3d-select" style="font-size:12px;opacity:0.85;white-space:nowrap;">
              Papier / format :
            </label>
            <select id="paper-3d-select" style="width:100%;padding:6px 10px;border:1px solid #c8c0a8;border-radius:6px;background:#fff;color:#111;font-size:13px;"></select>
          </div>
          <div id="paper-3d-mode-badge" style="font-size:12px;opacity:0.8;"></div>
        </div>
        <button id="paper-3d-close" type="button" style="border:none;background:#111;color:#fff;border-radius:6px;padding:7px 14px;cursor:pointer;font-size:13px;">Fermer</button>
      </div>
      <div id="paper-3d-canvas-wrap" style="position:relative;flex:1;width:100%;height:100%;background:#181818;overflow:hidden;cursor:grab;"></div>
      <div style="padding:8px 20px;background:#121212;color:#f7f1de;font-size:12px;opacity:0.75;text-align:center;">
        Glissez pour incliner le tirage et observer les reflets selon le papier choisi.
      </div>
    `;

    document.body.appendChild(modal);
    return modal;
  }

  function openPaper3DPreview(imageUrl, title, formats = [], selectedIndex = 0, onSelectFormat = null) {
    if (!window.THREE) {
      alert("Three.js n'est pas chargé. Ajoutez le script Three.js avant votre JS.");
      return;
    }

    if (typeof active3DCleanup === "function") {
      active3DCleanup();
      active3DCleanup = null;
    }

    const modal = ensure3DModal();
    const titleEl = document.getElementById("paper-3d-title");
    const selectEl = document.getElementById("paper-3d-select");
    const wrap = document.getElementById("paper-3d-canvas-wrap");
    const closeBtn = document.getElementById("paper-3d-close");

    titleEl.textContent = title || "Aperçu 3D";
    wrap.innerHTML = "";
    modal.style.display = "flex";

    const list = Array.isArray(formats) && formats.length > 0
      ? formats
      : [{ label: "Tirage standard lustré", prix: 0, image: imageUrl }];

    const safeIndex = Math.max(0, Math.min(Number(selectedIndex) || 0, list.length - 1));
    selectEl.innerHTML = "";
    list.forEach((f, idx) => {
      const opt = document.createElement("option");
      opt.value = String(idx);
      opt.textContent = f.prix ? `${f.label} — ${round2(f.prix)} €` : f.label;
      selectEl.appendChild(opt);
    });
    selectEl.value = String(safeIndex);

    const width = wrap.clientWidth || window.innerWidth;
    const height = wrap.clientHeight || (window.innerHeight - 90);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.05, 2.35);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    wrap.appendChild(renderer.domElement);

    const envTexture = createGlossEnvironment(renderer);
    scene.environment = envTexture;

    const ambient = new THREE.AmbientLight(0xffffff, 0.35);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffffff, 3.6);
    keyLight.position.set(3.4, 1.4, 2.1);
    keyLight.intensity = 3.8;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xced6b9, 0.45);
    rimLight.position.set(-2.5, -1.2, 2.5);
    scene.add(rimLight);

    const handleResize = () => {
      const w = wrap.clientWidth || window.innerWidth;
      const h = wrap.clientHeight || (window.innerHeight - 90);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    const currentFormat = list[safeIndex];
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin("anonymous");

    let mesh = null;
    let photoMat = null;
    let backingMat = null;
    let grainTex = null;

    const updateModeBadge = (label) => {
      const cfg = getPaperStyleConfig(label);
      const badgeEl = modal.querySelector("#paper-3d-mode-badge");
      if (badgeEl) {
        badgeEl.textContent = `Rendu actif : ${cfg.labelMode}`;
      }
    };

    const applyPaperToMaterials = (label) => {
      updateModeBadge(label);
      if (!photoMat || !backingMat) return;
      const cfg = getPaperStyleConfig(label);

      if (grainTex) grainTex.dispose();
      grainTex = createPhotoRagTexture(cfg.isMat);

      photoMat.roughness = cfg.roughness;
      photoMat.metalness = cfg.metalness;
      photoMat.clearcoat = cfg.clearcoat;
      photoMat.clearcoatRoughness = cfg.clearcoatRoughness;
      photoMat.envMapIntensity = cfg.envMapIntensity;
      photoMat.bumpMap = grainTex;
      photoMat.bumpScale = cfg.bumpScale;
      photoMat.needsUpdate = true;

      backingMat.color.setHex(cfg.backingColor);
      backingMat.roughness = cfg.roughness;
      backingMat.metalness = cfg.metalness;
      backingMat.clearcoat = cfg.clearcoat;
      backingMat.clearcoatRoughness = cfg.clearcoatRoughness;
      backingMat.envMapIntensity = cfg.envMapIntensity;
      backingMat.bumpMap = grainTex;
      backingMat.bumpScale = cfg.bumpScale;
      backingMat.needsUpdate = true;
    };

    const loadTextureIntoMesh = (url, label) => {
      updateModeBadge(label);
      const targetUrl = url || imageUrl;
      loader.load(targetUrl, (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        const cfg = getPaperStyleConfig(label);

        if (!mesh) {
          const imgW = texture.image?.width || 4;
          const imgH = texture.image?.height || 3;
          const ratio = imgW / imgH;
          const planeW = ratio >= 1 ? 3.2 : 3.2 * ratio;
          const planeH = ratio >= 1 ? 3.2 / ratio : 3.2;

          grainTex = createPhotoRagTexture(cfg.isMat);

          photoMat = new THREE.MeshPhysicalMaterial({
            map: texture,
            roughness: cfg.roughness,
            metalness: cfg.metalness,
            clearcoat: cfg.clearcoat,
            clearcoatRoughness: cfg.clearcoatRoughness,
            envMapIntensity: cfg.envMapIntensity,
            bumpMap: grainTex,
            bumpScale: cfg.bumpScale
          });

          backingMat = new THREE.MeshPhysicalMaterial({
            color: cfg.backingColor,
            roughness: cfg.roughness,
            metalness: cfg.metalness,
            clearcoat: cfg.clearcoat,
            clearcoatRoughness: cfg.clearcoatRoughness,
            envMapIntensity: cfg.envMapIntensity,
            bumpMap: grainTex,
            bumpScale: cfg.bumpScale
          });

          const materials = [backingMat, backingMat, backingMat, backingMat, photoMat, backingMat];
          const geometry = new THREE.BoxGeometry(planeW, planeH, 0.03);
          mesh = new THREE.Mesh(geometry, materials);
          scene.add(mesh);
        } else if (photoMat) {
          if (photoMat.map) photoMat.map.dispose();
          photoMat.map = texture;
          photoMat.needsUpdate = true;
          applyPaperToMaterials(label);
        }
      });
    };

    loadTextureIntoMesh(currentFormat.image || imageUrl, currentFormat.label);

 

      selectEl.onchange = () => {
      const idx = Number(selectEl.value);
      const chosen = list[idx] || list[0];
      if (!chosen) return;

const _cfg = getPaperStyleConfig(chosen?.label);
console.log("CHECK:", {
  label: chosen?.label,
  isMat: _cfg?.isMat,
  labelMode: _cfg?.labelMode,
  roughness: _cfg?.roughness
});
      updateModeBadge(chosen.label);
      applyPaperToMaterials(chosen.label);

      if (chosen.image && chosen.image !== imageUrl) {
        loadTextureIntoMesh(chosen.image, chosen.label);
      }

      if (typeof onSelectFormat === "function") {
        onSelectFormat(idx, chosen);
      }
    };

    let isDragging = false;
    let prevX = 0;
    let prevY = 0;
    let targetRotY = 0;
    let targetRotX = 0;

    const onPointerDown = (e) => {
      isDragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
      wrap.style.cursor = "grabbing";
    };

    const onPointerMove = (e) => {
      if (!isDragging) return;
      const dx = e.clientX - prevX;
      const dy = e.clientY - prevY;
      prevX = e.clientX;
      prevY = e.clientY;
      targetRotY += dx * 0.008;
      targetRotX = Math.max(-0.5, Math.min(0.5, targetRotX + dy * 0.006));
    };

    const onPointerUp = () => {
      isDragging = false;
      wrap.style.cursor = "grab";
    };

    wrap.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (mesh) {
        mesh.rotation.y += (targetRotY - mesh.rotation.y) * 0.1;
        mesh.rotation.x += (targetRotX - mesh.rotation.x) * 0.1;
      }
      renderer.render(scene, camera);
    };
    animate();

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
      selectEl.onchange = null;
      wrap.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      if (grainTex) grainTex.dispose();
      if (photoMat && photoMat.map) photoMat.map.dispose();
      if (photoMat) photoMat.dispose();
      if (backingMat) backingMat.dispose();
      if (envTexture) envTexture.dispose();
      renderer.dispose();
      modal.style.display = "none";
    };

    closeBtn.onclick = cleanup;
    modal.onclick = (e) => {
      if (e.target === modal) cleanup();
    };
    active3DCleanup = cleanup;
  }

  function initPhotoShopControls() {
    const blocs = document.querySelectorAll(".bloc-img");
    blocs.forEach((bloc, idx) => {
      if (bloc.querySelector(".photo-shop-controls")) return;

      const photoId = bloc.dataset.photoId || `photo-${idx + 1}`;
      const allowSpecialRequest = bloc.dataset.allowRequest === "true";
      const imgEl = bloc.querySelector("img");
      const imgSrc = imgEl ? imgEl.getAttribute("src") : "";
      const srcsetOriginal = imgEl ? imgEl.getAttribute("srcset") : null;
      let activeImgSrc = imgSrc;

      const customConfig = CONFIG_PAR_PHOTO[photoId] || {};
      const nomFichier = extraireNomFichier(imgSrc);
      const titre = customConfig.titre || nomFichier || bloc.dataset.photoTitle || `Photo ${idx + 1}`;
      const formats = customConfig.formats || FORMATS_PAR_DEFAUT;

      const oldTrigger = bloc.querySelector(".button-trigger");
      if (oldTrigger) oldTrigger.remove();

      const controls = document.createElement("div");
      controls.className = "photo-shop-controls";

      const titleEl = document.createElement("p");
      titleEl.className = "photo-shop-title";
      titleEl.textContent = titre;

      const selectEl = document.createElement("select");
      selectEl.className = "photo-format-select";
      selectEl.setAttribute("aria-label", `Choisir le format pour ${titre}`);
      formats.forEach((f, fIdx) => {
        const opt = document.createElement("option");
        opt.value = String(fIdx);
        opt.textContent = `${f.label} — ${round2(f.prix)} €`;
        selectEl.appendChild(opt);
      });

      selectEl.addEventListener("change", () => {
        const chosenFormat = formats[Number(selectEl.value)] || formats[0];
        if (chosenFormat && chosenFormat.image) {
          activeImgSrc = chosenFormat.image;
          if (imgEl) {
            if (srcsetOriginal) imgEl.removeAttribute("srcset");
            imgEl.src = chosenFormat.image;
          }
        } else {
          activeImgSrc = imgSrc;
          if (imgEl) {
            if (srcsetOriginal) imgEl.setAttribute("srcset", srcsetOriginal);
            imgEl.src = imgSrc;
          }
        }
      });

      const previewBtn = document.createElement("button");
      previewBtn.type = "button";
      previewBtn.className = "photo-add-btn";
      previewBtn.style.backgroundColor = "#3d2e28";
      previewBtn.textContent = "Aperçu 3D papier";
      previewBtn.addEventListener("click", () => {
        const currentIdx = Number(selectEl.value) || 0;
        openPaper3DPreview(
          activeImgSrc,
          titre,
          formats,
          currentIdx,
          (newIdx, chosenFormat) => {
            selectEl.value = String(newIdx);
            selectEl.dispatchEvent(new Event("change"));
            if (chosenFormat && chosenFormat.image) {
              activeImgSrc = chosenFormat.image;
            }
          }
        );
      });

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "photo-add-btn";
      addBtn.textContent = "Ajouter au panier";
      addBtn.addEventListener("click", () => {
        const chosenFormat = formats[Number(selectEl.value)] || formats[0];
        addToCart({
          key: `${photoId}__${chosenFormat.label}`,
          photoId,
          titre,
          format: chosenFormat.label,
          prix: round2(chosenFormat.prix),
          image: chosenFormat.image || activeImgSrc,
          qte: 1,
          allowSpecialRequest
        });
        toggleCart(true);
      });

      controls.appendChild(titleEl);
      controls.appendChild(selectEl);
      controls.appendChild(previewBtn);
      controls.appendChild(addBtn);
      bloc.appendChild(controls);
    });
  }

  window.toggleCart = function (open) {
    const drawer = document.getElementById("cart-drawer");
    const backdrop = document.getElementById("cart-backdrop");
    if (!drawer || !backdrop) return;
    drawer.classList.toggle("open", Boolean(open));
    backdrop.classList.toggle("open", Boolean(open));
  };

  function addToCart(item) {
    const existing = cart.find((i) => i.key === item.key);
    if (existing) {
      existing.qte += 1;
      if (item.allowSpecialRequest) {
        existing.allowSpecialRequest = true;
      }
    } else {
      cart.push(item);
    }
    saveAndRenderCart();
  }

  window.updateQty = function (index, delta) {
    if (!cart[index]) return;
    cart[index].qte += delta;
    if (cart[index].qte <= 0) {
      cart.splice(index, 1);
    }
    saveAndRenderCart();
  };

  window.removeItem = function (index) {
    cart.splice(index, 1);
    saveAndRenderCart();
  };

  window.clearCart = function () {
    cart = [];
    const noteEl = document.getElementById("special-request-input");
    if (noteEl) noteEl.value = "";
    const deliveryEl = document.getElementById("delivery-info-input");
    if (deliveryEl) deliveryEl.value = "";
    saveAndRenderCart();
  };

  function computeCartTotals() {
    let total = 0;
    const normalizedItems = cart.map((item) => {
      const unitPrice = round2(item.prix);
      const qty = Math.max(1, parseInt(item.qte, 10) || 1);
      const lineTotal = round2(unitPrice * qty);
      total = round2(total + lineTotal);
      return {
        ...item,
        prix: unitPrice,
        qte: qty,
        lineTotal
      };
    });
    return { items: normalizedItems, total };
  }

  function saveAndRenderCart() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));

    const badge = document.getElementById("cart-count-badge");
    const container = document.getElementById("cart-items-container");
    const footer = document.getElementById("cart-footer");
    const totalEl = document.getElementById("cart-total-value");
    const paypalContainer = document.getElementById("paypal-button-container");
    const requestWrapper = document.getElementById("special-request-wrapper");
    const requestInput = document.getElementById("special-request-input");
    const deliveryWrapper = document.getElementById("delivery-info-wrapper");
    const deliveryInput = document.getElementById("delivery-info-input");
    if (!badge || !container || !footer || !totalEl) return;

    const totalQty = cart.reduce((sum, item) => sum + (parseInt(item.qte, 10) || 0), 0);
    badge.textContent = String(totalQty);

    if (cart.length === 0) {
      container.innerHTML =
        '<p class="cart-empty">Votre panier est vide. Sélectionnez une photo et un format pour commencer.</p>';
      footer.style.display = "none";
      if (paypalContainer) paypalContainer.style.display = "none";
      if (requestWrapper) requestWrapper.style.display = "none";
      if (requestInput) requestInput.value = "";
      if (deliveryWrapper) deliveryWrapper.style.display = "none";
      if (deliveryInput) deliveryInput.value = "";
      return;
    }

    footer.style.display = "block";
    if (paypalContainer) paypalContainer.style.display = "block";
    if (deliveryWrapper) deliveryWrapper.style.display = "block";

    const allowRequest = hasEligibleRequestItem();
    if (requestWrapper) {
      requestWrapper.style.display = allowRequest ? "block" : "none";
    }
    if (!allowRequest && requestInput) {
      requestInput.value = "";
    }

    const { items, total } = computeCartTotals();

    container.innerHTML = items
      .map((item, idx) => {
        return `
          <div class="cart-item">
            <img src="${escapeAttr(item.image)}" alt="${escapeAttr(item.titre)}">
            <div class="cart-item-info">
              <div><strong>${escapeAttr(item.titre)}</strong></div>
              <div class="cart-item-format">${escapeAttr(item.format)}</div>
              <div class="cart-item-actions">
                <button type="button" class="cart-qte-btn" onclick="updateQty(${idx}, -1)">-</button>
                <span>${item.qte}</span>
                <button type="button" class="cart-qte-btn" onclick="updateQty(${idx}, 1)">+</button>
                <strong style="margin-left: 6px;">${item.lineTotal.toFixed(2)} €</strong>
                <button type="button" class="cart-remove-btn" onclick="removeItem(${idx})">Retirer</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    totalEl.textContent = total.toFixed(2);
    tryInitPayPalButton();
  }

  function tryInitPayPalButton(retries = 20) {
    if (paypalRendered) return;
    const container = document.getElementById("paypal-button-container");
    if (!container) return;

    if (typeof window.paypal === "undefined" || !window.paypal.Buttons) {
      if (retries > 0) {
        setTimeout(() => tryInitPayPalButton(retries - 1), 250);
      } else {
        console.error("SDK PayPal introuvable : vérifiez la balise <script src='https://www.paypal.com/sdk/js?...'>");
      }
      return;
    }

    paypalRendered = true;
    container.innerHTML = "";

    window.paypal
      .Buttons({
        createOrder: function (data, actions) {
          const { items, total } = computeCartTotals();
          if (items.length === 0 || total <= 0) {
            alert("Votre panier est vide.");
            return Promise.reject(new Error("Panier vide"));
          }

          const specialRequest = getSpecialRequest();
          const deliveryInfo = getDeliveryInfo();
          const combinedCustomId = buildCombinedCustomId(specialRequest, deliveryInfo);
          const totalStr = total.toFixed(2);
          const paypalItems = items.map((item) => ({
            name: `${item.titre} - ${item.format}`.slice(0, 127),
            unit_amount: {
              currency_code: "EUR",
              value: item.prix.toFixed(2)
            },
            quantity: String(item.qte)
          }));

          return actions.order.create({
            purchase_units: [
              {
                description: "Commande tirages photographiques",
                ...(combinedCustomId ? { custom_id: combinedCustomId } : {}),
                amount: {
                  currency_code: "EUR",
                  value: totalStr,
                  breakdown: {
                    item_total: {
                      currency_code: "EUR",
                      value: totalStr
                    }
                  }
                },
                items: paypalItems
              }
            ]
          });
        },
        onApprove: function (data, actions) {
          const specialRequest = getSpecialRequest();
          const deliveryInfo = getDeliveryInfo();
          const { items, total } = computeCartTotals();

          return actions.order.capture().then(function (details) {
            const payerName =
              details && details.payer && details.payer.name && details.payer.name.given_name
                ? details.payer.name.given_name
                : "client";

            console.log("Commande confirmée :", {
              orderId: data.orderID,
              payerName,
              specialRequest,
              deliveryInfo,
              items,
              total
            });

            alert(`Merci ${payerName}, votre commande a bien été réglée.`);
            window.clearCart();
            window.toggleCart(false);
          });
        },
        onCancel: function () {
          console.log("Paiement PayPal annulé par l'utilisateur.");
        },
        onError: function (err) {
          console.error("Erreur PayPal Buttons :", err);
          alert("Une erreur est survenue lors de l'initialisation ou du traitement du paiement PayPal.");
        }
      })
      .render("#paypal-button-container");
  }

  function boot() {
    initPhotoShopControls();
    saveAndRenderCart();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();