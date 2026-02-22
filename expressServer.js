// const { Middleware } = require('swagger-express-middleware');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');

const http = require('http');
const fs = require('fs');
const path = require('path');
const swaggerUI = require('swagger-ui-express');
const jsYaml = require('js-yaml');
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const bodyParser = require('body-parser');
const OpenApiValidator = require('express-openapi-validator');
const logger = require('./logger');
const config = require('./config');
const { AjvOptions } = require('express-openapi-validator/dist/framework/ajv/options');

function loadOpenApiSpec(openApiYamlPath) {
  const raw = fs.readFileSync(openApiYamlPath, 'utf8');
  return jsYaml.safeLoad(raw);
}

function getWeatherSchema(spec) {
  const schema = spec?.components?.schemas?.Weather;
  if (!schema) throw new Error("Weather schema not found");
  return schema;
}


class ExpressServer {
  constructor(port, openApiYaml) {
    this.port = port;
    this.app = express();
    this.openApiPath = openApiYaml;
    try {
      this.schema = jsYaml.safeLoad(fs.readFileSync(openApiYaml));
    } catch (e) {
      logger.error('failed to start Express Server', e.message);
    }
    this.setupMiddleware();
  }

  setupMiddleware() {
    // this.setupAllowedMedia();
    this.app.use(cors());
    this.app.use(bodyParser.json({ limit: '14MB' }));
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: false }));
    this.app.use(cookieParser());


    const spec = loadOpenApiSpec(this.openApiPath);
    const weatherSchema = getWeatherSchema(spec);

    const ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(ajv);

    /* Task 4: add a custom AJV keyword for validating realistic temperature values
        before schema compilation */
    // it must ensure temperature is between -90 and 60 celsius degrees
    ajv.addKeyword({
      keyword: 'x-realisticTemperature',
      type: 'number',
      /* schema refers here to the value given to the keyword in schema (true in this case),
         data is the actual value being validated */
      validate: function realisticTemperature (schema, data) {
        if (!schema) return true // accept validation if the keyword is set to false 
          const valid = data >= -90 && data <= 60; 
          if (!valid) {
            realisticTemperature.errors = [{
              keyword: 'x-realisticTemperature',
              message: 'temperature must be between -90 and 60 celsius degrees',
              params: { error: 'out of allowed range' } 
            }]
        }
        return valid;
      }
    })

    const validateWeather = ajv.compile(weatherSchema);

    const weatherValidateMiddleware = (req, res, next) => {
      // log the execution of the middleware
      console.log('AJV middleware executed');
      const ok = validateWeather(req.body);

       if (!ok) {
        // log the error
        console.log('Execution is stopped due to validation errors:', validateWeather.errors);
        return res.status(400).json({
          error: "VALIDATION_FAILED",
          message: "Invalid weather payload",
          details: (validateWeather.errors || []).map(e => ({
            path: e.instancePath || e.schemaPath,
            message: e.message
          }))
        });
      }

      // Task 3: add custom validation rules for specific city codes
      const cityCode = req.body?.cityCode;
      if (cityCode == 'DXB'&& req.body.temperature <= 0) {
         // log the error
        console.log('Execution is stopped due to validation errors')
        return res.status(400).json({
          error: "VALIDATION_FAILED",
          message: "temperature must be above 0 for city code DXB",
          details: [{ path: "/temperature", message: "temperature must be above 0 for city code DXB" }]
        })
      }
      if (cityCode == 'HEL' && (req.body.temperature < -40 || req.body.temperature > 40)) {
         // log the error
        console.log('Execution is stopped due to validation errors');
        return res.status(400).json({
          error: "VALIDATION_FAILED",
          message: "temperature must be between -40 and 40 for city code HEL",
          details: [{ path: "/temperature", message: "temperature must be between -40 and 40 for city code HEL" }]
        })
      }

      /* temperature validation is now handled by the custom AJV keyword, 
        so we can remove the old validation logic here 

      const t = req.body?.temperature;
      if (ok && typeof t === 'number' && (t < -60 || t > 60)) {
        return res.status(400).json({
          error: "VALIDATION_FAILED",
          message: "temperature must be between -60 and 60",
          details: [{ path: "/temperature", message: "out of allowed range" }]
        });
      }

      */
      next();
    };

    // for step D test this line gets commented out and moved after the OpenApiValidator middleware
    this.app.post('/weather', weatherValidateMiddleware);


    // Simple test to see that the server is up and responding
    this.app.get('/hello', (req, res) => res.send(`Hello World. path: ${this.openApiPath}`));
    // Send the openapi document *AS GENERATED BY THE GENERATOR*
    this.app.get('/openapi', (req, res) => res.sendFile((path.join(__dirname, 'api', 'openapi.yaml'))));
    // View the openapi document in a visual interface. Should be able to test from this page
    this.app.use('/api-docs', swaggerUI.serve, swaggerUI.setup(this.schema));
    this.app.get('/login-redirect', (req, res) => {
      res.status(200);
      res.json(req.query);
    });
    this.app.get('/oauth2-redirect.html', (req, res) => {
      res.status(200);
      res.json(req.query);
    });
    this.app.use(
      OpenApiValidator.middleware({
        apiSpec: this.openApiPath,
        operationHandlers: path.join(__dirname),
        fileUploader: { dest: config.FILE_UPLOAD_PATH },

        validateRequests: false 
      }),
    );

    /* new place for testing Step D: change middleware order to have the validation middleware after the OpenApiValidator
    this.app.post('/weather', weatherValidateMiddleware); */
  }

  launch() {
    // eslint-disable-next-line no-unused-vars
    this.app.use((err, req, res, next) => {
      // format errors
      res.status(err.status || 500).json({
        message: err.message || err,
        errors: err.errors || '',
      });
    });

    http.createServer(this.app).listen(this.port);
    console.log(`Listening on port ${this.port}`);
  }

  async close() {
    if (this.server !== undefined) {
      await this.server.close();
      console.log(`Server on port ${this.port} shut down`);
    }
  }
}

module.exports = ExpressServer;
