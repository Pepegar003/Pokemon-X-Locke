// save_manager.js

// CRC16-CCITT implementation for Gen 6/7 Save Blocks
function crc16_ccitt(data, offset, length) {
    let crc = 0xFFFF;
    for (let i = 0; i < length; i++) {
        crc ^= data[offset + i] << 8;
        for (let j = 0; j < 8; j++) {
            if ((crc & 0x8000) !== 0) {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc = crc << 1;
            }
        }
    }
    return crc & 0xFFFF;
}

window.SaveManager = {
    buffer: null,
    dataView: null,
    uint8: null,

    // Block Metadata
    BLOCK_INFO_OFFSET: 0x65400,
    
    // Block offsets and IDs
    BLOCK_ITEMS_ID: 1,
    BLOCK_ITEMS_OFFSET: 0x00400,
    BLOCK_ITEMS_LEN: 0x00B88,

    BLOCK_MISC_ID: 11,
    BLOCK_MISC_OFFSET: 0x04200,
    BLOCK_MISC_LEN: 0x00140,

    BLOCK_ZUKAN_ID: 20,
    BLOCK_ZUKAN_OFFSET: 0x15000,
    BLOCK_ZUKAN_LEN: 0x006A0,

    BLOCK_HOF_ID: 36,
    BLOCK_HOF_OFFSET: 0x19400,
    BLOCK_HOF_LEN: 0x01B40,

    BLOCK_MYSTERY_ID: 41,
    BLOCK_MYSTERY_OFFSET: 0x1BC00,
    BLOCK_MYSTERY_LEN: 0x1A90,

    loadSave: function(arrayBuffer) {
        if (arrayBuffer.byteLength !== 415232) {
            throw new Error("El archivo no parece ser un 'main' de Pokémon X/Y válido (tamaño incorrecto).");
        }
        this.buffer = arrayBuffer;
        this.dataView = new DataView(this.buffer);
        this.uint8 = new Uint8Array(this.buffer);

        // Verify Magic BEEF
        const magic1 = this.uint8[this.BLOCK_INFO_OFFSET + 0x10];
        const magic2 = this.uint8[this.BLOCK_INFO_OFFSET + 0x11];
        const magic3 = this.uint8[this.BLOCK_INFO_OFFSET + 0x12];
        const magic4 = this.uint8[this.BLOCK_INFO_OFFSET + 0x13];
        // "FEEB" in little endian is 46 45 45 42
        if (magic1 !== 0x46 || magic2 !== 0x45 || magic3 !== 0x45 || magic4 !== 0x42) {
            throw new Error("Firma BEEF no encontrada. ¿Estás seguro de que es un save de Gen 6?");
        }

        console.log("Save loaded successfully!");
    },

    getBadges: function() {
        // Badges are at offset 0xC of the Misc block
        return this.uint8[this.BLOCK_MISC_OFFSET + 0xC];
    },

    getMoney: function() {
        // Money is at offset 0x8 of the Misc block as a 32-bit little endian integer
        return this.dataView.getUint32(this.BLOCK_MISC_OFFSET + 0x8, true);
    },

    getCaughtSpecies: function() {
        const caughtOffset = this.BLOCK_ZUKAN_OFFSET + 0x8;
        const caught = [];
        // Max species in Gen 6 is 721
        for (let species = 1; species <= 721; species++) {
            const byteIndex = Math.floor((species - 1) / 8);
            const bitIndex = (species - 1) % 8;
            if (this.uint8[caughtOffset + byteIndex] & (1 << bitIndex)) {
                caught.push(species);
            }
        }
        return caught;
    },

    hasSeenShiny: function() {
        // Region 2 (Shiny Male/Genderless) at 0x128
        // Region 3 (Shiny Female) at 0x188
        const region2Offset = this.BLOCK_ZUKAN_OFFSET + 0x128;
        const region3Offset = this.BLOCK_ZUKAN_OFFSET + 0x188;
        
        for (let i = 0; i < 0x60; i++) {
            if (this.uint8[region2Offset + i] > 0 || this.uint8[region3Offset + i] > 0) {
                return true;
            }
        }
        return false;
    },

    hasBeatenLeague: function() {
        // First Hall of Fame entry's index is at offset 0x1B0
        const hofIndexVal = this.dataView.getUint32(this.BLOCK_HOF_OFFSET + 0x1B0, true);
        return (hofIndexVal >>> 31) === 1;
    },

    getEnigmaBerryCount: function() {
        // Enigma Berry ID is 208
        // Berries pocket starts at 0xA68 relative to Items block
        const berriesOffset = this.BLOCK_ITEMS_OFFSET + 0xA68;
        for (let i = 0; i < 64; i++) {
            const offset = berriesOffset + (i * 4);
            const itemId = this.dataView.getUint16(offset, true);
            const qty = this.dataView.getUint16(offset + 2, true);
            if (itemId === 208) {
                return qty;
            }
        }
        return 0;
    },

    consumeEnigmaBerry: function() {
        const berriesOffset = this.BLOCK_ITEMS_OFFSET + 0xA68;
        for (let i = 0; i < 64; i++) {
            const offset = berriesOffset + (i * 4);
            const itemId = this.dataView.getUint16(offset, true);
            const qty = this.dataView.getUint16(offset + 2, true);
            if (itemId === 208 && qty > 0) {
                // Consume 1
                this.dataView.setUint16(offset + 2, qty - 1, true);
                
                // Update Checksum for Items Block
                this.updateChecksum(this.BLOCK_ITEMS_ID, this.BLOCK_ITEMS_OFFSET, this.BLOCK_ITEMS_LEN);
                return true;
            }
        }
        return false;
    },

    injectItem: function(itemId, quantity, cardTitle) {
        if (!this.dataView) return false;

        let slotIndex = -1;
        for (let i = 0; i < 24; i++) {
            const offset = this.BLOCK_MYSTERY_OFFSET + 0x100 + i * 0x108;
            if (this.uint8[offset] === 0 && this.uint8[offset + 1] === 0) {
                slotIndex = i;
                break;
            }
        }

        if (slotIndex === -1) return false;

        const offset = this.BLOCK_MYSTERY_OFFSET + 0x100 + slotIndex * 0x108;
        for (let i = 0; i < 0x108; i++) {
            this.uint8[offset + i] = 0;
        }

        const cardId = Math.floor(Math.random() * 2000) + 1000;
        this.dataView.setUint16(offset + 0x00, cardId, true);

        const titleStr = cardTitle || "Mision Completada";
        for (let i = 0; i < Math.min(titleStr.length, 36); i++) {
            this.dataView.setUint16(offset + 2 + (i * 2), titleStr.charCodeAt(i), true);
        }

        this.uint8[offset + 0x50] = 0; // CardLocation
        this.uint8[offset + 0x51] = 1; // CardType = 1 (Item)
        this.uint8[offset + 0x52] = 0;
        this.uint8[offset + 0x53] = 0;

        this.dataView.setUint16(offset + 0x68, itemId, true);
        this.dataView.setUint16(offset + 0x70, quantity, true);

        this.updateChecksum(this.BLOCK_MYSTERY_ID, this.BLOCK_MYSTERY_OFFSET, this.BLOCK_MYSTERY_LEN);
        return true;
    },

    generateWC6: function(speciesId, abilitySlot = 4) {
        const wc6 = new Uint8Array(264);
        const dv = new DataView(wc6.buffer);

        // Basic WC6 properties
        dv.setUint16(0x00, Math.floor(Math.random() * 2000) + 1, true); // Random CardID
        
        // Title (Gacha Reward!)
        const title = "Premio Gacha!";
        for(let i=0; i<title.length; i++) {
            dv.setUint16(0x02 + i*2, title.charCodeAt(i), true);
        }

        dv.setUint8(0x51, 0); // CardType: 0 = Pokemon
        dv.setUint8(0x52, 0); // GiftUsed: False
        
        // Pokemon Info
        dv.setUint16(0x82, speciesId, true); // Species
        dv.setUint8(0xD0, 1); // Level 1
        dv.setUint8(0xD1, 0); // IsEgg = False
        
        dv.setUint8(0xA0, 0xFF); // Nature = Random
        dv.setUint8(0xA1, 3); // Gender = Random
        dv.setUint8(0xA2, abilitySlot); // AbilityType (0=Ab1, 1=Ab2, 2=HA, 3=Rand12, 4=Rand12H)
        dv.setUint8(0xA3, 1); // PIDType = Random
        dv.setUint16(0xA6, 254, true); // MetLocation = A lovely place
        dv.setUint8(0x76, 4); // Pokéball (Pokéball)
        
        // Max IVs so it's a reward!
        dv.setUint8(0xAF, 31);
        dv.setUint8(0xB0, 31);
        dv.setUint8(0xB1, 31);
        dv.setUint8(0xB2, 31);
        dv.setUint8(0xB3, 31);
        dv.setUint8(0xB4, 31);

        return wc6;
    },

    injectPokemon: function(speciesId, abilitySlot = 4) {
        const wc6 = this.generateWC6(speciesId, abilitySlot);
        
        // Find empty slot
        const cardStart = this.BLOCK_MYSTERY_OFFSET + 0x100; // After flags
        let slot = -1;
        
        for (let i = 0; i < 24; i++) {
            const offset = cardStart + (i * 264);
            let isEmpty = true;
            for (let j = 0; j < 8; j++) {
                if (this.uint8[offset + j] !== 0) {
                    isEmpty = false;
                    break;
                }
            }
            if (isEmpty) {
                slot = i;
                break;
            }
        }

        if (slot === -1) {
            alert("No tienes más espacio de WonderCards. Recibe tus regalos en el Centro Pokémon y bórralas del álbum.");
            return false;
        }

        // Inject
        const offset = cardStart + (slot * 264);
        this.uint8.set(wc6, offset);

        // Set Received flag
        // The flags are 256 bytes (2048 bits) at the start of MysteryBlock
        const cardId = new DataView(wc6.buffer).getUint16(0, true);
        const byteIndex = Math.floor(cardId / 8);
        const bitIndex = cardId % 8;
        this.uint8[this.BLOCK_MYSTERY_OFFSET + byteIndex] |= (1 << bitIndex);

        // Update Checksum for MysteryGift Block
        this.updateChecksum(this.BLOCK_MYSTERY_ID, this.BLOCK_MYSTERY_OFFSET, this.BLOCK_MYSTERY_LEN);
        return true;
    },

    updateChecksum: function(blockId, blockOffset, blockLen) {
        const checksum = crc16_ccitt(this.uint8, blockOffset, blockLen);
        const checksumOffset = this.BLOCK_INFO_OFFSET + 0x14 + (blockId * 8) + 6;
        this.dataView.setUint16(checksumOffset, checksum, true);
    },

    downloadSave: function() {
        const blob = new Blob([this.buffer], { type: "application/octet-stream" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = "main";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }
};
